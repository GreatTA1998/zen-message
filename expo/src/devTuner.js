// TEMPORARY tuning scaffold. Delete before merging feat/glass-lens-toggle.
// To remove everything: git revert <this tuner commit>, or:
//   1. Delete expo/src/devTuner.js.
//   2. Delete the DevTuner import and <DevTuner /> mount in expo/App.js.
//   3. Delete the useTune imports and remove every change marked TEMP-TUNER in
//      expo/src/GlassPill.js and expo/src/ComposerFooter.js.
// Search for "TEMP-TUNER" or "useTune" to find all call sites. Set TUNER_ENABLED to false to disable.

import { useRef, useState, useSyncExternalStore } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const TUNER_ENABLED = true;

let overrides = {};
const defaults = {};
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => overrides;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function update(changes) {
  const next = { ...overrides };
  for (const [k, v] of Object.entries(changes)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  overrides = next;
  listeners.forEach((fn) => fn());
}

function parse(color) {
  if (!color || color === 'transparent') return [0, 0, 0, 0];
  if (typeof color !== 'string') return [255, 255, 255, 1];
  let m = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  m = color.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const p = m[1].split(',').map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  return [255, 255, 255, 1];
}
function rgba(color, alpha) {
  const p = parse(color);
  return 'rgba(' + p[0] + ', ' + p[1] + ', ' + p[2] + ', ' + Math.round((alpha === undefined ? p[3] : alpha) * 100) / 100 + ')';
}

const value = (k, fallback) => {
  if (has(overrides, k)) return overrides[k];
  const colorKey = k.endsWith('Alpha') ? k.slice(0, -5) + 'Color' : null;
  if (colorKey && has(overrides, colorKey)) return parse(overrides[colorKey])[3];
  return has(defaults, k) ? defaults[k] : fallback;
};
const intentColors = { anytime: '#BBF7D0', scheduled: '#FDE68A', realtime: '#BFDBFE' };

function resolveColor(group, fallback, context) {
  const ck = group + 'Color', ak = group + 'Alpha';
  if (!has(overrides, ck) && !has(overrides, ak)) return fallback;
  let color = has(overrides, ck) ? overrides[ck] : fallback;
  if (color === 'intent') color = intentColors[context] || intentColors.anytime;
  return rgba(color, has(overrides, ak) ? overrides[ak] : undefined);
}

/** Returns the in-memory override, or the original value when nothing overrides it. */
export function useTune(key, fallback, context) {
  const o = useSyncExternalStore(subscribe, snapshot, snapshot);
  if (!TUNER_ENABLED) return fallback;

  if (key === 'composer') {
    if (!fallback) return null;
    defaults.composerColor = fallback.color;
    defaults.composerAlpha = parse(fallback.color)[3];
    defaults.composerGlass = fallback.glass;
    if (!has(o, 'composerColor') && !has(o, 'composerAlpha') && !has(o, 'composerGlass')) return fallback;
    return { color: resolveColor('composer', fallback.color), glass: value('composerGlass', fallback.glass), changed: true };
  }
  if (key === 'track' || key === 'thumb' || key === 'lensTint') {
    defaults[key + 'Color'] = fallback;
    defaults[key + 'Alpha'] = parse(fallback)[3];
    return resolveColor(key, key === 'lensTint' && fallback === 'transparent' ? 'rgba(255,255,255,1)' : fallback, context);
  }
  if (key === 'trackContrast') {
    defaults.trackColor = 'transparent';
    defaults.trackAlpha = 0;
  }
  defaults[key] = fallback;
  return has(o, key) ? o[key] : fallback;
}

const color = (items) => items;
const glass = [['Regular', 'regular'], ['Clear', 'clear'], ['None', 'none']];
const alpha = (key, label) => ({ key, label, num: true, min: 0, max: 1, step: 0.05, presets: [['0%', 0], ['25%', 0.25], ['50%', 0.5], ['75%', 0.75], ['100%', 1]] });

const sections = [
  ['Composer', [
    { key: 'composerColor', label: 'Background', presets: color([
      ['Gray frosted', 'rgba(220,224,230,0.78)', { composerAlpha: undefined, composerGlass: undefined }],
      ['White frosted', 'rgba(255,255,255,0.82)', { composerAlpha: undefined, composerGlass: undefined }],
      ['Clear glass', 'rgba(255,255,255,0)', { composerAlpha: undefined, composerGlass: 'clear' }],
      ['Darker slate', 'rgba(30,41,59,0.88)', { composerAlpha: undefined, composerGlass: undefined }],
      ['Warm paper', 'rgba(246,235,215,0.94)', { composerAlpha: undefined, composerGlass: undefined }],
    ]) },
    alpha('composerAlpha', 'Background alpha'),
    { key: 'composerGlass', label: 'Composer glass', presets: glass },
  ]],
  ['Toggle track', [
    { key: 'trackColor', label: 'Track color', presets: [
      ['Gray', 'rgba(120,120,128,0.2)'], ['White', 'rgba(255,255,255,0.5)'], ['Slate', 'rgba(30,41,59,0.16)'], ['Warm', 'rgba(246,235,215,0.7)'],
    ] },
    alpha('trackAlpha', 'Track alpha'),
    { key: 'trackContrast', label: 'Contrast while lifted', num: true, min: 0, max: 0.5, step: 0.05, presets: [['None', 0], ['Slightly darker', 0.1], ['Darker', 0.2], ['Much darker', 0.35]] },
  ]],
  ['Thumb at rest', [
    { key: 'thumbColor', label: 'Thumb color', presets: [
      ['White', '#FFFFFF'], ['Light slate', '#CBD5E1'], ['Warm', '#F6EBD7'], ['Intent color', 'intent'],
    ] },
    alpha('thumbAlpha', 'Thumb alpha'),
  ]],
  ['Lifted thumb lens', [
    { key: 'lensGlass', label: 'Lens glass', presets: [['Clear', 'clear'], ['Regular', 'regular']] },
    { key: 'lensTintColor', label: 'Lens tint', presets: [
      ['None', 'transparent', { lensTintAlpha: undefined }],
      ['White 10%', 'rgba(255,255,255,0.1)', { lensTintAlpha: undefined }],
      ['White 20%', 'rgba(255,255,255,0.2)', { lensTintAlpha: undefined }],
      ['White 30%', 'rgba(255,255,255,0.3)', { lensTintAlpha: undefined }],
      ['Dark 10%', 'rgba(0,0,0,0.1)', { lensTintAlpha: undefined }],
      ['Dark 20%', 'rgba(0,0,0,0.2)', { lensTintAlpha: undefined }],
    ] },
    alpha('lensTintAlpha', 'Lens tint alpha'),
    { key: 'lensSolid', label: 'Solid fill remaining while lifted', num: true, min: 0, max: 1, step: 0.05, presets: [['Fade fully', 0], ['Keep 10%', 0.1], ['Keep 25%', 0.25], ['Keep 50%', 0.5]] },
    { key: 'lensScale', label: 'Lift scale', num: true, min: 1, max: 1.25, step: 0.01, presets: [['1.00', 1], ['1.12', 1.12], ['1.18', 1.18], ['1.25', 1.25]] },
    { key: 'lensMagnify', label: 'Label magnification', num: true, min: 1, max: 1.3, step: 0.02, presets: [['1.00', 1], ['1.10', 1.1], ['1.18', 1.18], ['1.30', 1.3]] },
  ]],
  ['Labels', [
    { key: 'activeLabel', label: 'Active label', presets: [['Black', '#1C1C1C'], ['Slate', '#334155'], ['Brown', '#5C4033'], ['White', '#FFFFFF']] },
    { key: 'inactiveLabel', label: 'Inactive labels', presets: [['Gray', '#6A6A6A'], ['Black', '#1C1C1C'], ['Light gray', '#A1A1AA'], ['White', '#FFFFFF']] },
  ]],
];

function show(v) {
  if (v === undefined || v === null) return 'none';
  if (typeof v === 'number') return String(Math.round(v * 100) / 100);
  return String(v);
}

export function DevTuner() {
  const o = useSyncExternalStore(subscribe, snapshot, snapshot);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(null);
  const scroll = useRef(null);
  if (!TUNER_ENABLED) return null;

  const copy = async () => {
    const text = JSON.stringify(o, null, 2);
    setCopied(text);
    try {
      const Clipboard = require('expo-clipboard');
      await Clipboard.setStringAsync(text);
    } catch (_) {
      // The selectable text below remains available if clipboard access fails.
    }
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  return (
    <View pointerEvents="box-none" style={[s.root, { top: insets.top + 4 }]}>
      {!open ? (
        <Pressable testID="dev-tuner-open" accessibilityRole="button" accessibilityLabel="Open tuner" onPress={() => { setCopied(null); setOpen(true); }} style={s.fab}>
          <Text style={s.icon}>🎛</Text>
        </Pressable>
      ) : (
        <View testID="dev-tuner-panel" style={[s.panel, { maxHeight: Math.round(height * 0.48) }]}>
          <View style={s.header}>
            <Text style={s.title}>🎛 Tuner ({Object.keys(o).length})</Text>
            <Pressable testID="dev-tuner-close" accessibilityRole="button" accessibilityLabel="Collapse tuner" onPress={() => setOpen(false)} style={s.action}>
              <Text style={s.actionText}>Collapse</Text>
            </Pressable>
          </View>
          <View style={s.actions}>
            <Pressable testID="dev-tuner-reset" accessibilityRole="button" onPress={() => {
              overrides = {};
              listeners.forEach((fn) => fn());
              setCopied(null);
            }} style={s.action}><Text style={s.actionText}>Reset all</Text></Pressable>
            <Pressable testID="dev-tuner-copy" accessibilityRole="button" onPress={copy} style={s.action}><Text style={s.actionText}>Copy values</Text></Pressable>
          </View>
          <ScrollView ref={scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
            {copied !== null ? (
              <View style={s.copyBox}>
                <Text style={s.label}>Current overrides</Text>
                <Text testID="dev-tuner-values" selectable style={s.copyText}>{copied}</Text>
              </View>
            ) : null}
            {sections.map(([title, controls]) => (
              <View key={title} style={s.section}>
                <Text style={s.sectionTitle}>{title}</Text>
                {controls.map((c) => {
                  const current = value(c.key, c.num ? 0 : undefined);
                  const step = (dir) => {
                    const n = Math.max(c.min, Math.min(c.max, Number(current || 0) + dir * c.step));
                    update({ [c.key]: Math.round(n * 100) / 100 });
                  };
                  return (
                    <View key={c.key} style={s.control}>
                      <View style={s.row}>
                        <Text style={s.label}>{c.label}: <Text style={s.value}>{show(current)}</Text></Text>
                        {c.num ? (
                          <View style={s.steppers}>
                            <Pressable testID={'dev-tuner-' + c.key + '-minus'} accessibilityRole="button" accessibilityLabel={'Decrease ' + c.label} onPress={() => step(-1)} style={s.step}><Text style={s.stepText}>−</Text></Pressable>
                            <Pressable testID={'dev-tuner-' + c.key + '-plus'} accessibilityRole="button" accessibilityLabel={'Increase ' + c.label} onPress={() => step(1)} style={s.step}><Text style={s.stepText}>+</Text></Pressable>
                          </View>
                        ) : null}
                      </View>
                      <View style={s.chips}>
                        <Pressable accessibilityRole="button" onPress={() => update({ [c.key]: undefined })} style={[s.chip, !has(o, c.key) && s.chipOn]}>
                          <Text style={[s.chipText, !has(o, c.key) && s.chipTextOn]}>Default</Text>
                        </Pressable>
                        {c.presets.map(([name, v, extra]) => {
                          const on = has(o, c.key) && o[c.key] === v;
                          return (
                            <Pressable key={name} testID={'dev-tuner-' + c.key + '-' + name.replace(/[^a-z0-9]+/gi, '-')} accessibilityRole="button" accessibilityLabel={c.label + ': ' + name} onPress={() => update({ [c.key]: v, ...(extra || {}) })} style={[s.chip, on && s.chipOn]}>
                              <Text style={[s.chipText, on && s.chipTextOn]}>{name}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { position: 'absolute', left: 8, right: 8, zIndex: 1000, elevation: 20, alignItems: 'flex-end' },
  fab: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(30,30,36,0.88)', boxShadow: '0 2px 8px rgba(0,0,0,0.2)' },
  icon: { fontSize: 21 },
  panel: { alignSelf: 'stretch', backgroundColor: '#18181B', borderRadius: 18, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.3)' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 10 },
  title: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  action: { backgroundColor: '#3F3F46', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  actionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  content: { paddingHorizontal: 12, paddingBottom: 12 },
  section: { marginTop: 6 },
  sectionTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', marginBottom: 6 },
  control: { marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  label: { color: '#E4E4E7', fontSize: 12, flexShrink: 1 },
  value: { color: '#A1A1AA' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  chip: { backgroundColor: '#3F3F46', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  chipOn: { backgroundColor: '#FFFFFF' },
  chipText: { color: '#FFFFFF', fontSize: 12 },
  chipTextOn: { color: '#18181B', fontWeight: '600' },
  steppers: { flexDirection: 'row', gap: 5, marginLeft: 8 },
  step: { width: 30, height: 28, borderRadius: 8, backgroundColor: '#3F3F46', alignItems: 'center', justifyContent: 'center' },
  stepText: { color: '#FFFFFF', fontSize: 17, lineHeight: 20 },
  copyBox: { backgroundColor: '#27272A', borderRadius: 10, padding: 10, marginBottom: 8, gap: 4 },
  copyText: { color: '#FFFFFF', fontSize: 12, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
});
