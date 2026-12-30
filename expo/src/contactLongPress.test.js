import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import * as contactOrder from './contactOrder.js';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const source = readFileSync(new URL('./ContactStrip.js', import.meta.url), 'utf8');
const code = babel.transformSync(source, {
  filename: 'ContactStrip.js', configFile: false, babelrc: false,
  plugins: [require.resolve('@babel/plugin-transform-react-jsx'), require.resolve('@babel/plugin-transform-modules-commonjs')],
}).code;

function setup(web = false, deferred = false) {
  const hooks = [], effects = [], listeners = {}, measurements = [];
  let cursor = 0;
  const events = [];
  const react = {
    useContext: () => false,
    useId: () => 'id',
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useRef(initial) { const i = cursor++; return hooks[i] ??= { current: initial }; },
    useState(initial) {
      const i = cursor++;
      if (!(i in hooks)) hooks[i] = initial;
      return [hooks[i], (next) => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next; }];
    },
    useEffect(fn, deps) {
      const i = cursor++;
      const prev = hooks[i];
      if (!prev || deps.some((d, j) => d !== prev.deps[j])) {
        effects.push(() => { prev?.cleanup?.(); hooks[i] = { deps, cleanup: fn() }; });
      }
    },
  };
  class Value { constructor(v) { this.v = v; } setValue(v) { this.v = v; } }
  const native = {
    Animated: { Value, View: 'Animated.View', timing: () => ({ start() {} }) },
    Platform: { OS: web ? 'web' : 'ios' }, Pressable: 'Pressable', ScrollView: 'ScrollView',
    StyleSheet: { create: (s) => s }, Text: 'Text', View: 'View',
  };
  const modules = {
    react,
    'react-native': native,
    'react-native-svg': { __esModule: true, default: 'Svg' },
    '@expo/vector-icons': { MaterialCommunityIcons: 'Icon' },
    './OutlineIcons': { PlusIcon: 'PlusIcon' },
    './contacts': { PersonAvatar: 'PersonAvatar' },
    './defaultAvatarPick': { assignContactAvatars: () => ({}) },
    './contactOrder': contactOrder,
    './feedback': { tick: (kind) => events.push(['haptic', kind]) },
    './notifications/policy': { starKind: () => null },
    './ReplyLaterMarker': { ReplyLaterMarker: 'ReplyLaterMarker' },
    './people': { normalizeCode: (id) => id },
    './chatTheme': {
      Redact: {}, web, tap: (...s) => s,
      useTheme: () => ({ styles: {}, mode: 'dark' }),
    },
  };
  const module = { exports: {} };
  const window = {
    addEventListener(name, fn) { (listeners[name] ??= new Set()).add(fn); },
    removeEventListener(name, fn) { listeners[name]?.delete(fn); },
  };
  runInNewContext(code, {
    module, exports: module.exports, require: (name) => {
      assert.ok(name in modules, name); return modules[name];
    },
    React: { createElement: (type, props, ...children) => ({ type, key: props?.key, props: { ...props, children } }) },
    window, Date, Number, Math, Promise, setTimeout: () => 0,
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  });
  const contacts = [{ id: '1', firstName: 'Mom' }, { id: 'g2', firstName: 'Group' }];
  let menu = null;
  const props = {
    contacts, selectedContactId: '1', panel: 'chat',
    onPick: (item) => { events.push(['tap', item.id]); menu = null; },
    onHold: (item, anchor) => { events.push(['menu', item.id]); menu = item.id; assert.ok(anchor); },
    onHoldDrag: (item) => { events.push(['drag', item.id]); if (menu === item.id) menu = null; },
    onReorder: (ids) => events.push(['reorder', ...ids]),
  };
  let tree, nodes;
  function render() {
    cursor = 0;
    tree = module.exports.ContactStrip(props);
    nodes = [];
    const walk = (el) => {
      if (Array.isArray(el)) return el.forEach(walk);
      if (!el || typeof el !== 'object' || !el.props) return;
      if (typeof el.props.cellRef === 'function') {
        const props = el.props;
        props.cellRef({
          measureInWindow(cb) {
            const m = () => cb(12, 100, 52, 70);
            if (deferred) measurements.push(m); else m();
          },
        });
        props.onLayout({ nativeEvent: { layout: { x: 12 + props.index * 62, width: 52 } } });
      }
      nodes.push(el);
      walk(el.props.children);
    };
    walk(tree);
    while (effects.length) effects.shift()();
  }
  render();
  const contact = (id) => nodes.find((n) => n.props?.onLongPress && n.props?.item?.id === id).props;
  const emit = (x, type = 'move') => {
    if (web) {
      const name = { move: 'pointermove', up: 'pointerup', cancel: 'pointercancel' }[type];
      for (const fn of [...(listeners[name] ?? [])]) fn({ clientX: x, pointerType: 'mouse', cancelable: false });
    } else if (type === 'move') tree.props.onTouchMove({ nativeEvent: { pageX: x } });
    else if (type === 'up') tree.props.onTouchEnd();
    else tree.props.onTouchCancel();
    render();
  };
  const start = (id = '1') => {
    const slot = nodes.find((n) => n.props?.item?.id === id);
    if (web) slot.props.onPointerDown({ clientX: 30 });
    else tree.props.onTouchStart({ nativeEvent: { pageX: 30 } });
    return contact(id);
  };
  const hold = (id = '1') => { start(id).onLongPress(); render(); };
  return {
    events, start, hold, emit, contact,
    menu: () => menu,
    measure: () => { while (measurements.length) measurements.shift()(); render(); },
    scrollEnabled: () => nodes.find((n) => n.type === 'ScrollView').props.scrollEnabled,
  };
}

for (const web of [false, true]) {
  const platform = web ? 'web' : 'native';
  test(platform + ': each contact and group avatar opens its menu with a haptic during the hold, and release leaves it open', () => {
    for (const id of ['1', 'g2']) {
      const h = setup(web, true);
      h.hold(id);
      assert.deepEqual(h.events, [['haptic', 'Medium']], 'measures the anchor when the hold is recognized');
      h.measure();
      assert.equal(h.menu(), id);
      assert.equal(h.scrollEnabled(), false);
      h.contact(id).onPress();
      h.emit(33, 'move');
      h.emit(33, 'up');
      h.contact(id).onPress();
      assert.equal(h.menu(), id);
      assert.deepEqual(h.events, [['haptic', 'Medium'], ['menu', id]]);
      assert.equal(h.scrollEnabled(), true);
    }
  });

  test(platform + ': a short tap still picks the contact without opening its menu', () => {
    const h = setup(web);
    const c = h.start('g2');
    c.onPress();
    assert.deepEqual(h.events, [['tap', 'g2']]);
    assert.equal(h.menu(), null);
  });

  test(platform + ': dragging after the menu opens dismisses it and reorders contacts', () => {
    for (const deferred of [false, true]) {
      const h = setup(web, deferred);
      h.hold();
      if (!deferred) assert.equal(h.menu(), '1');
      h.emit(100, 'move');
      h.measure();
      assert.equal(h.menu(), null);
      h.emit(100, 'up');
      assert.equal(h.menu(), null);
      assert.deepEqual(h.events.filter((e) => e[0] === 'reorder'), [['reorder', 'G2', '1']]);
      assert.equal(h.events.filter((e) => e[0] === 'tap').length, 0);
    }
  });
}

test('a cancelled hold does not dismiss or reopen an already visible contact menu', () => {
  const h = setup();
  h.hold();
  h.emit(30, 'cancel');
  assert.equal(h.menu(), '1');
  assert.deepEqual(h.events, [['haptic', 'Medium'], ['menu', '1']]);
});
