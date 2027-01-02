import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import * as appUpdate from './appUpdate.js';
import * as timing from './snackbarTiming.js';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const { SNACKBAR_TIMING } = timing;
const compiled = Object.fromEntries(['SilentUpdates', 'Snackbar'].map((name) => [
  name,
  babel.transformSync(readFileSync(new URL('./' + name + '.js', import.meta.url), 'utf8'), {
    filename: name + '.js', configFile: false, babelrc: false,
    plugins: [require.resolve('@babel/plugin-transform-react-jsx'), require.resolve('@babel/plugin-transform-modules-commonjs')],
  }).code,
]));

function setup(t, platform = 'ios') {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const components = new Map();
  let current = null;
  let pending = [];
  let tree = null;
  let props = { ready: true };
  let root;
  let mounted = true;
  let rendering = false;

  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const slot = () => {
    const i = current.cursor++;
    return current.hooks[i] ??= {};
  };
  const react = {
    useRef(initial) {
      const h = slot();
      return h.ref ??= { current: initial };
    },
    useState(initial) {
      const h = slot();
      if (!('value' in h)) h.value = typeof initial === 'function' ? initial() : initial;
      h.set ??= (next) => {
        const value = typeof next === 'function' ? next(h.value) : next;
        if (!Object.is(value, h.value)) { h.value = value; render(); }
      };
      return [h.value, h.set];
    },
    useCallback(fn, deps) {
      const h = slot();
      if (!same(h.deps, deps)) { h.deps = deps; h.value = fn; }
      return h.value;
    },
    useEffect(fn, deps) {
      const h = slot();
      if (!same(h.deps, deps)) {
        h.deps = deps;
        pending.push(() => { h.cleanup?.(); h.cleanup = fn(); });
      }
    },
  };

  let visited;
  function build(el, path, out) {
    if (Array.isArray(el)) return el.forEach((child, i) => build(child, path + '.' + i, out));
    if (el == null || typeof el === 'boolean') return;
    if (typeof el !== 'object') { out.push(el); return; }
    if (typeof el.type === 'function') {
      const key = path + ':' + el.type.name;
      visited.add(key);
      if (!components.has(key)) components.set(key, { hooks: [], cursor: 0 });
      const previous = current;
      current = components.get(key);
      current.cursor = 0;
      const result = el.type(el.props);
      current = previous;
      build(result, key, out);
      return;
    }
    const node = { type: el.type, props: el.props, children: [] };
    build(el.props.children, path + '/' + String(el.props.testID || el.type), node.children);
    out.push(node);
  }
  function dispose(key) {
    for (const h of components.get(key).hooks) h?.cleanup?.();
    components.delete(key);
  }
  function render() {
    if (rendering || !mounted || !root) return;
    rendering = true;
    try {
      visited = new Set();
      const out = [];
      build(root(props), 'root', out);
      for (const key of [...components.keys()]) if (!visited.has(key)) dispose(key);
      tree = out;
      const effects = pending;
      pending = [];
      effects.forEach((fn) => fn());
    } finally { rendering = false; }
  }

  const animation = { duration: () => animation };
  const storage = new Map();
  const modules = {
    react,
    'react-native': {
      AppState: {}, Platform: { OS: platform },
      ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', Text: 'Text', View: 'View',
      StyleSheet: { create: (s) => s },
    },
    'expo-updates': {
      isEnabled: true, isEmbeddedLaunch: false, updateId: 'updated-id',
      manifest: { extra: { expoClient: { extra: { updateTitle: 'Update notice stays longer and closes with X' } } } },
    },
    'expo-constants': { __esModule: true, default: { expoConfig: { extra: {} } } },
    '@react-native-async-storage/async-storage': {
      __esModule: true,
      default: {
        getItem: async (key) => storage.get(key) ?? null,
        setItem: async (key, value) => { storage.set(key, value); },
      },
    },
    './updateNotice': {},
    './externalFlow.js': {},
    '@expo/vector-icons': { Feather: 'Feather' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
    'react-native-reanimated': {
      __esModule: true, default: { View: 'Animated.View' },
      FadeIn: animation, FadeOut: animation,
      makeMutable: (value) => ({ value }),
      useSharedValue: (value) => react.useRef({ value }).current,
      useAnimatedStyle: (fn) => fn(),
      withSpring: (value) => value,
    },
    './chatTheme': {
      tap: (...base) => base,
      useTheme: (make) => { const theme = { ink: 'ink', paper: 'paper', faint: 'faint', tokens: { snackbar: { text: 'ink', actionBackground: 'ink', actionText: 'paper' } } }; return { ...theme, styles: make(theme) }; },
    },
    './GlassPill': { GlassPill: 'GlassPill' },
    './useKeyboardInset': { useKeyboardInset: () => [0, { value: 0 }] },
    './appUpdate': appUpdate,
    './snackbarTiming.js': timing,
  };
  function load(name) {
    const module = { exports: {} };
    runInNewContext(compiled[name], {
      module, exports: module.exports, Date, Promise, Math,
      setTimeout: (...args) => setTimeout(...args),
      clearTimeout: (...args) => clearTimeout(...args),
      setInterval: () => 1,
      clearInterval: () => {},
      require: (id) => { assert.ok(id in modules, 'unexpected import ' + id); return modules[id]; },
      React: { createElement: (type, p, ...children) => ({ type, props: { ...p, children } }) },
    });
    return module.exports;
  }

  const unmount = () => {
    if (!mounted) return;
    for (const key of [...components.keys()]) dispose(key);
    mounted = false;
  };
  t.after(unmount);

  async function advance(ms) {
    t.mock.timers.tick(ms);
    for (let i = 0; i < 10; i++) await Promise.resolve();
  }
  function find(predicate, nodes = tree ?? []) {
    for (const n of nodes) {
      if (!n || typeof n !== 'object') continue;
      if (predicate(n)) return n;
      const found = find(predicate, n.children);
      if (found) return found;
    }
    return null;
  }
  function text(nodes = tree ?? []) {
    return nodes.map((n) => typeof n === 'object' ? text(n.children) : String(n)).join('');
  }
  return {
    async startUpdates() {
      const silent = await import('./silentUpdate.js');
      modules['./silentUpdate'] = silent;
      modules['./Snackbar'] = load('Snackbar');
      const { UpdatedNotice } = load('SilentUpdates');
      root = (p) => reactCreate(UpdatedNotice, p);
      render();
      await advance(500);
    },
    async startDownloadUpdates(initial = {}) {
      const silent = await import('./silentUpdate.js');
      modules['./silentUpdate'] = silent;
      modules['./Snackbar'] = load('Snackbar');
      let state = { ...initial };
      modules['expo-updates'].useUpdates = () => state;
      modules['react-native'].AppState = {
        currentState: 'active',
        addEventListener: () => ({ remove() {} }),
      };
      modules['./updateNotice'] = { createForegroundUpdateChecker: () => async () => {}, FOREGROUND_UPDATE_CHECK_MS: 60000 };
      const { SilentUpdates, UpdatedNotice } = load('SilentUpdates');
      root = () => ({ type: 'Root', props: { children: [reactCreate(SilentUpdates, {}), reactCreate(UpdatedNotice, { ready: true })] } });
      render();
      return {
        set(next) { state = { ...state, ...next }; render(); },
        ready: (id = 'new-update') => { state = { isDownloading: false, isUpdatePending: true, downloadedUpdate: { updateId: id } }; render(); },
        banner: () => find((n) => n.props.testID === 'update-ready-notice'),
        restart: () => find((n) => n.props.testID === 'update-ready-notice-action'),
        spinner: () => find((n) => n.type === 'ActivityIndicator'),
        bannerText: () => { const n = find((node) => node.props.testID === 'update-ready-notice'); return n ? text([n]) : ''; },
        close: () => find((n) => n.props.testID === 'update-ready-notice-close'),
      };
    },
    startSnackbar(onDismiss) {
      const { Snackbar } = load('Snackbar');
      props = { text: 'Notice', onDismiss, durationMs: SNACKBAR_TIMING.updateVisibleMs };
      root = (p) => reactCreate(Snackbar, p);
      render();
    },
    rerender(next = {}) { props = { ...props, ...next }; render(); },
    advance, find, text, unmount,
    notice: () => find((n) => typeof n.props.testID === 'string' && ['updated-notice', 'snackbar'].includes(n.props.testID)),
    dismiss: () => find((n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Dismiss'),
  };
}
function reactCreate(type, props) { return { type, props: { ...props, children: [] } }; }

for (const platform of ['ios', 'android']) {
  test(platform + ': update snackbar dismisses when Dismiss is pressed', async (t) => {
    const h = setup(t, platform);
    await h.startUpdates();
    assert.match(h.text(), /Update notice stays longer and closes with X/);
    const button = h.dismiss();
    assert.ok(button);
    assert.equal(button.props.accessibilityRole, 'button');
    button.props.onPress();
    assert.equal(h.notice(), null);
    await h.advance(SNACKBAR_TIMING.updateVisibleMs);
    assert.equal(h.notice(), null);
  });

  test(platform + ': update snackbar auto-hides at its original deadline despite re-renders', async (t) => {
    const h = setup(t, platform);
    await h.startUpdates();
    assert.ok(h.notice());
    await h.advance(3000);
    h.rerender();
    h.rerender({ ready: false });
    h.rerender({ ready: true });
    await h.advance(SNACKBAR_TIMING.updateVisibleMs - 3001);
    assert.ok(h.notice());
    assert.ok(h.dismiss());
    await h.advance(1);
    assert.equal(h.notice(), null);
    await h.advance(1000);
    assert.equal(h.notice(), null);
  });
}

test('snackbar keeps its deadline and calls the latest dismiss callback after re-rendering', async (t) => {
  const h = setup(t);
  const calls = [];
  h.startSnackbar(() => calls.push('first'));
  await h.advance(2000);
  h.rerender({ onDismiss: () => calls.push('latest') });
  await h.advance(SNACKBAR_TIMING.updateVisibleMs - 2001);
  assert.deepEqual(calls, []);
  await h.advance(1);
  assert.deepEqual(calls, ['latest']);
});

for (const platform of ['ios', 'android']) {
  test(platform + ': checking without a download or finishing a fast download shows no download snackbar', async (t) => {
    const h = setup(t, platform);
    const u = await h.startDownloadUpdates({ isChecking: true });
    await h.advance(1000);
    u.set({ isChecking: false });
    assert.equal(u.banner(), null);

    u.set({ isDownloading: true });
    await h.advance(299);
    assert.equal(u.banner(), null);
    u.ready();
    await h.advance(300);
    assert.match(h.text(), /New version ready/);
    assert.ok(u.restart());
    assert.equal(u.spinner(), null);
  });

  test(platform + ': download snackbar transitions in place to the ready restart snackbar', async (t) => {
    const h = setup(t, platform);
    const u = await h.startDownloadUpdates({ isDownloading: true });
    await h.advance(200);
    u.set({ downloadProgress: 0.5 });
    await h.advance(100);
    assert.ok(u.banner());
    assert.equal(h.text(), 'Checking for updates…');
    assert.ok(u.spinner());
    assert.equal(u.restart(), null);

    await h.advance(20000);
    assert.equal(h.text(), 'Checking for updates…');
    u.ready();
    assert.equal(u.bannerText(), 'New version readyRestart');
    assert.ok(u.restart());
    assert.equal(u.spinner(), null);
    u.close().props.onPress();
    assert.equal(u.banner(), null);
  });

  test(platform + ': failed download hides quietly and a later download can show again', async (t) => {
    const h = setup(t, platform);
    const u = await h.startDownloadUpdates({ isDownloading: true });
    await h.advance(300);
    assert.ok(u.banner());
    u.set({ isDownloading: false, downloadError: new Error('offline') });
    assert.equal(u.banner(), null);

    u.set({ isDownloading: true });
    await h.advance(299);
    assert.equal(u.banner(), null);
    u.set({ isDownloading: false });
    await h.advance(1000);
    assert.equal(u.banner(), null);

    u.set({ isDownloading: true, downloadError: undefined });
    await h.advance(300);
    assert.ok(u.banner());
    assert.equal(h.text().includes('Checking for updates…'), true);
  });

  test(platform + ': dismissing a download does not dismiss the completed update', async (t) => {
    const h = setup(t, platform);
    const u = await h.startDownloadUpdates({ isDownloading: true });
    await h.advance(500);
    u.close().props.onPress();
    assert.equal(u.banner(), null);
    u.set({ downloadProgress: 0.8 });
    await h.advance(500);
    assert.equal(u.banner(), null);
    u.ready();
    h.rerender();
    assert.ok(u.banner());
    assert.equal(h.notice(), null);
    assert.equal(u.bannerText(), 'New version readyRestart');
    assert.ok(u.restart());
  });
}

test('web does not show an update download snackbar', async (t) => {
  const h = setup(t, 'web');
  const u = await h.startDownloadUpdates({ isDownloading: true });
  await h.advance(1000);
  assert.equal(u.banner(), null);
});
