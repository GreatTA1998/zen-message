import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import * as contactOrder from './contactOrder.js';
import * as contactGeometry from './contactGeometry.js';
import * as messageBubble from './messageBubble.js';
import * as themeTokens from './themeTokens.js';
import * as willReplySoon from './data/willReplySoon.js';
const { replySoonAction } = willReplySoon;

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
    useLayoutEffect(fn, deps) { return react.useEffect(fn, deps); },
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
    useWindowDimensions: () => ({ width: 402, height: 874, fontScale: 1 }),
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
    './contactGeometry.js': contactGeometry,
    './feedback': { tick: (kind) => events.push(['haptic', kind]) },
    './notifications/policy': { starKind: () => null },
    './ReplyLaterMarker': { ReplyLaterMarker: 'ReplyLaterMarker' },
    './data/willReplySoon.js': willReplySoon,
    './fontPrefs': { useFont: () => ({ scale: 1.25 }) },
    './people': { normalizeCode: (id) => id },
    './messageBubble.js': messageBubble,
    './themeTokens.js': themeTokens,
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
    window, Date, Number, Math, Promise, setTimeout: () => 0, clearTimeout() {},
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
    events, start, hold, emit, contact, props,
    measureNames(widths) {
      const measured = nodes.filter((n) => typeof n.type === 'function' && n.type.name === 'MeasuredName');
      assert.equal(measured.length, contacts.length * 2);
      for (const n of measured) {
        const text = n.type(n.props);
        text.props.onLayout({ nativeEvent: { layout: { width: widths[n.props.name] } } });
      }
      render();
    },
    avatar: (id) => {
      // ContactSlot has its own hooks in React; isolate them from the parent strip in this mock.
      const slot = nodes.find((n) => n.props?.item?.id === id);
      assert.ok(slot);
      const savedCursor = cursor;
      cursor = 1000;
      const rendered = slot.type(slot.props);
      cursor = savedCursor;
      const flatten = (el) => Array.isArray(el) ? el.flatMap(flatten) : el && typeof el === 'object' && el.props ? [el, ...flatten(el.props.children)] : [];
      const all = flatten(rendered);
      const avatar = all.find((n) => typeof n.type === 'function' && n.type.name === 'ContactAvatar');
      assert.ok(avatar);
      return { avatar, all };
    }, listeners, render, find: (id) => nodes.find((n) => n.props?.testID === id),
    menu: () => menu, contacts,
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

const chatSource = readFileSync(new URL('./ChatScreen.js', import.meta.url), 'utf8');
const compile = (text, filename) => babel.transformSync(text, {
  filename, configFile: false, babelrc: false,
  plugins: [require.resolve('@babel/plugin-transform-react-jsx'), require.resolve('@babel/plugin-transform-modules-commonjs')],
}).code;
const menuCode = compile(readFileSync(new URL('./MessageActions.js', import.meta.url), 'utf8'), 'MessageActions.js');

function menuSetup(web) {
  const h = setup(web);
  const docEvents = {};
  const target = (map) => ({
    addEventListener(name, fn) { (map[name] ??= new Set()).add(fn); },
    removeEventListener(name, fn) { map[name]?.delete(fn); },
  });
  const document = target(docEvents);
  const actions = [];
  let contactMenu = null;
  let cleanup;
  const createElement = (type, props, ...children) => ({ type, key: props?.key, props: { ...props, children } });
  const React = { createElement };
  const c = h.contacts[0];
  c.status = 'active';
  const ctx = {
    React, web, Platform: { OS: web ? 'web' : 'ios' }, document, contacts: h.contacts,
    useRef: (current) => ({ current }),
    useEffect: (fn) => { cleanup = fn(); },
    setTimeout: () => 0, clearTimeout() {},
    isGroupId: (id) => id.startsWith('g'),
    setGroupSheet() {},
    closeMenus() { contactMenu = null; },
    layerAt: { x: 0, y: 0 },
    setContactMenu: (next) => { contactMenu = typeof next === 'function' ? next(contactMenu) : next; },
    notifyFor: (item) => item.notifyAll === true,
    tick() {}, flashNotice() {}, console,
    setReplyLater: async (id, on) => { actions.push(['unread', id, on]); h.contacts.find((x) => x.id === id).replyLater = on; },
    replySoonAction, noteReplyLaterTap() {}, setReplyLaterTaps() {}, reportClientError() {},
    onNotifyAll: (on, item) => { actions.push(['notify', item.id, on]); item.notifyAll = on; },
    archiveContact: (item) => actions.push(['archive', item.id]),
    setReporting: (item) => actions.push(['report', item.id]),
    block: async (item) => { actions.push(['block', item.id]); return ''; },
  };
  const modules = {
    react: (() => {
      const states = [];
      let cursor = 0;
      return {
        reset() { cursor = 0; },
        useState: (v) => {
          const i = cursor++;
          if (!(i in states)) states[i] = v;
          return [states[i], (next) => { states[i] = typeof next === 'function' ? next(states[i]) : next; }];
        },
      };
    })(),
    'react-native': {
      Modal: 'Modal', Pressable: 'Pressable', StyleSheet: { create: (x) => x }, Text: 'Text', TextInput: 'TextInput', View: 'View',
      useWindowDimensions: () => ({ width: 402, height: 874 }),
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    './GlassPill': { GlassPill: 'GlassPill' },
    './Toggle': { ToggleMenuRow: 'ToggleMenuRow' },
    './MenuMoreRow': { MenuMoreRow: (props) => ({ type: 'View', props: { children: [props.children, { type: 'Pressable', props: { testID: props.moreID, onPress: props.onToggle, children: [] } }] } }) },
    './OutlineIcons': { OutlineIcon: 'OutlineIcon' },
    './ReactionBar': { ReactionStrip: 'ReactionStrip' },
    './chatTheme': { useTheme: () => ({ styles: {} }), tap: (...x) => x },
    './replies': { popoverFrame: () => ({ left: 0, top: 0 }) },
    './attachments': { ATTACH_VIDEO_FILE_ENABLED: false },
  };
  const menuModule = { exports: {} };
  runInNewContext(menuCode, {
    module: menuModule, exports: menuModule.exports, React,
    require: (name) => { assert.ok(name in modules, name); return modules[name]; },
  });
  ctx.ActionMenu = menuModule.exports.ActionMenu;

  const holdStart = chatSource.indexOf('onHold={(item, anchor)') + 'onHold={'.length;
  const holdEnd = chatSource.indexOf(' onHoldDrag=', holdStart) - 1;
  const dragStart = chatSource.indexOf('onHoldDrag={', holdEnd) + 'onHoldDrag={'.length;
  const dragEnd = chatSource.indexOf(' onReorder=', dragStart) - 1;
  const line = chatSource.split('\n').find((l) => l.includes('testID="contact-menu"')).trim();
  const expression = line.slice(1, -1);
  const lift = chatSource.slice(chatSource.indexOf('  const swallowLiftClick ='), chatSource.indexOf('  useEffect(() => { setReplyingTo(null);'));
  const handler = chatSource.slice(chatSource.indexOf('  const onReplyLater ='), chatSource.indexOf('  const openGroup ='));
  runInNewContext(compile(
    lift + handler + '\nmodule.exports = { hold: (' + chatSource.slice(holdStart, holdEnd) + '), drag: (' +
    chatSource.slice(dragStart, dragEnd) + '), render: () => (' + expression + '), getMenu: () => contactMenu };',
    'ChatScreen.js',
  ) + '', (() => {
    const module = { exports: {} };
    Object.defineProperty(ctx, 'contactMenu', { get: () => contactMenu, configurable: true });
    ctx.module = module;
    ctx.exports = module.exports;
    return ctx;
  })());
  // The compiled ChatScreen snippet assigns its exported handlers to ctx.module.
  const chat = ctx.module.exports;
  h.props.onHold = chat.hold;
  h.props.onHoldDrag = chat.drag;
  h.render();

  const dispatch = (type, onTarget) => {
    let stopped = false;
    const event = {
      type, pointerType: web ? 'touch' : undefined, clientX: 30, cancelable: false,
      preventDefault() {}, stopPropagation() { stopped = true; }, stopImmediatePropagation() { stopped = true; },
    };
    for (const map of [h.listeners, docEvents]) {
      for (const fn of [...(map[type] ?? [])]) {
        if (stopped) return false;
        fn(event);
      }
    }
    if (stopped) return false;
    onTarget?.();
    return true;
  };
  const walk = (el, out = []) => {
    if (Array.isArray(el)) { el.forEach((x) => walk(x, out)); return out; }
    if (!el || typeof el !== 'object' || !el.props) return out;
    if (typeof el.type === 'function' && el.type && modules['./MenuMoreRow'].MenuMoreRow === el.type) return walk(el.type(el.props), out);
    out.push(el);
    walk(el.props.children, out);
    return out;
  };
  const menu = () => chat.render();
  const item = (id) => {
    const m = menu();
    if (!m) return null;
    modules.react.reset();
    const nodes = walk(m.type(m.props));
    return nodes.find((n) => n.props.testID === id) || null;
  };
  const marker = () => {
    h.render();
    const { avatar, all } = h.avatar('1');
    const marked = walk(avatar.type(avatar.props)).some((n) => n.type === 'ReplyLaterMarker' && n.props.id === '1');
    const button = all.find((n) => n.props.testID === 'contact-1');
    assert.equal(button.props.accessibilityLabel.includes('Will reply soon'), marked);
    return marked;
  };
  const open = (compatibilityClick = false) => {
    if (web) dispatch('pointerdown');
    h.hold('1');
    assert.ok(menu(), 'menu opens during the hold');
    if (web) {
      dispatch('pointerup');
      dispatch('touchend');
      if (compatibilityClick) assert.equal(dispatch('click'), false, 'compatibility click after lifting is swallowed');
      h.render();
    } else h.emit(30, 'up');
    assert.ok(menu(), 'menu remains open after release');
  };
  const press = (id) => {
    const row = item(id);
    assert.ok(row, 'menu item ' + id);
    if (web) {
      dispatch('pointerdown');
      dispatch('touchstart');
      dispatch('pointerup');
      dispatch('touchend');
      dispatch('click', () => item(id)?.props.onPress());
    } else row.props.onPress();
    h.render();
  };
  return { h, c, actions, menu, item, marker, open, press, cleanup: () => cleanup?.() };
}

for (const web of [false, true]) {
  const platform = web ? 'web' : 'native';
  for (const compatibilityClick of web ? [false, true] : [false]) {
    const suffix = web ? (compatibilityClick ? ' with compatibility click' : ' without compatibility click') : '';
    test(platform + suffix + ': long-pressing an avatar and pressing Mark as unread toggles the marker on and off', () => {
      const t = menuSetup(web);
      try {
        assert.equal(t.marker(), false);
        t.open(compatibilityClick);
        assert.equal(t.item('contact-reply-later').props.label, 'Will reply soon');
        assert.equal(t.item('contact-reply-later').props.kind, 'checkbox');
        assert.equal(t.item('contact-reply-later').props.value, false);
        t.press('contact-reply-later');
        assert.equal(t.c.replyLater, true);
        assert.equal(t.marker(), true);
        assert.ok(t.menu(), 'menu stays open');
        assert.equal(t.item('contact-reply-later').props.label, 'Will reply soon');
        assert.equal(t.item('contact-reply-later').props.value, true);
        t.press('contact-reply-later');
        assert.equal(t.c.replyLater, false);
        assert.equal(t.marker(), false);
        assert.ok(t.menu(), 'menu stays open');
        assert.deepEqual(t.actions, [['unread', '1', true], ['unread', '1', false]]);
      } finally { t.cleanup(); }
    });
  }

  test(platform + ': contact menu toggles stay open, and other actions close the menu', () => {
    const cases = [
      ['contact-notify', ['notify', '1', true]],
      ['contact-archive', ['archive', '1']],
      ['contact-report', ['report', '1']],
      ['contact-block', ['block', '1']],
    ];
    for (const [id, expected] of cases) {
      const t = menuSetup(web);
      try {
        t.open(false);
        if (id === 'contact-notify') {
          const row = t.item(id);
          assert.equal(row.type, 'ToggleMenuRow');
          assert.equal(row.props.label, 'Always notify');
          assert.equal(row.props.kind, undefined);
          assert.equal(row.props.value, false);
          t.press(id);
          assert.ok(t.menu(), 'starring keeps the menu open');
          assert.equal(t.item(id).props.value, true);
          t.press(id);
          assert.ok(t.menu(), 'unstarring keeps the menu open');
          assert.equal(t.item(id).props.value, false);
          assert.deepEqual(t.actions, [expected, ['notify', '1', false]]);
          continue;
        }
        if (id === 'contact-report' || id === 'contact-block') {
          assert.equal(t.item(id), null);
          t.press('contact-archive-more');
          assert.ok(t.menu(), 'submenu keeps the menu open');
          if (id === 'contact-block') assert.ok(t.item(id).props.children);
        }
        t.press(id);
        assert.deepEqual(t.actions, [expected]);
        assert.equal(t.menu(), null);
        assert.equal(t.marker(), false);
      } finally { t.cleanup(); }
    }
  });
}

for (const web of [false, true]) {
  test((web ? 'web' : 'native') + ': measured inactive names extend into the gaps without changing uniform spacing', () => {
    const h = setup(web);
    h.contacts[0].firstName = 'Dennis';
    h.contacts[1].firstName = 'Franco';
    h.contacts.push({ id: 'long', firstName: 'Alexandra Montgomery' }, { id: 'cap', firstName: 'Extremely long contact name' });
    h.props.selectedContactId = 'none';
    h.render();
    const widths = { Dennis: 54, Franco: 53, 'Alexandra Montgomery': 130, 'Extremely long contact name': 500 };
    // Render the hidden measurement components and deliver their native layout events.
    h.measureNames(widths);
    const expected = [
      { id: '1', width: 54, labelWidth: 56, ellipsis: 'clip' },
      { id: 'g2', width: 54, labelWidth: 56, ellipsis: 'clip' },
      { id: 'long', width: 128, labelWidth: 130, ellipsis: 'clip' },
      { id: 'cap', width: Math.floor(402 * 0.6) - 10, labelWidth: Math.floor(402 * 0.6) - 8, ellipsis: 'tail' },
    ];
    const flat = (s) => Array.isArray(s) ? Object.assign({}, ...s.map(flat)) : (s || {});
    for (const e of expected) {
      const { all } = h.avatar(e.id);
      const slot = all[0].props.children.flat(Infinity).find(Boolean);
      assert.equal(flat(slot.props.style).width, e.width);
      const caption = all.find((n) => typeof n.type === 'function' && n.type.name === 'ContactCaption');
      const rendered = caption.type(caption.props);
      const text = rendered.props.children.flat(Infinity).find(Boolean);
      assert.equal(flat(text.props.style).width, e.labelWidth);
      assert.equal(flat(text.props.style).maxWidth, e.labelWidth);
      assert.equal(text.props.ellipsizeMode, e.ellipsis);
    }
  });
}
