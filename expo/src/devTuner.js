// TEMPORARY tuning scaffold. Delete before merging feat/glass-lens-toggle.
// To remove everything: revert all TEMP tuner commits, or:
//   1. Delete expo/src/devTuner.js.
//   2. Delete the DevTuner import and <DevTuner /> mount in expo/App.js.
//   3. Delete the useTune imports and remove every change marked TEMP-TUNER in
//      expo/src/GlassPill.js and expo/src/ComposerFooter.js.
// Search for "TEMP-TUNER" or "useTune" to find all call sites. Set TUNER_ENABLED to false to disable.

import { useState, useSyncExternalStore } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const TUNER_ENABLED = true;

const defaults = {
  material: 'clear',
  tint: 'white',
  strength: 0.2,
  lensScale: 1.12,
  lensMagnify: 1.18,
  activeLabel: null,
  intentColor: 'label',
  solidTinted: false,
};
let overrides = {};
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => overrides;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function update(changes) {
  const next = { ...overrides, ...changes };
  if (Object.keys(changes).some((k) => k === 'tint' || k === 'strength')) {
    next.solidTinted = next.material === 'solid';
  }
  overrides = next;
  listeners.forEach((fn) => fn());
}

/** Returns the in-memory override, or the original value when nothing overrides it. */
export function useTune(key, fallback) {
  const o = useSyncExternalStore(subscribe, snapshot, snapshot);
  return TUNER_ENABLED && has(o, key) ? o[key] : fallback;
}

function Choices({ title, name, options, current }) {
  return (
    <View style={s.row}>
      <Text style={s.label} numberOfLines={1}>{title}</Text>
      <View style={s.chips}>
        {options.map(([text, v]) => {
          const on = current === v;
          return (
            <Pressable key={text} testID={'dev-tuner-' + name + '-' + text.replace(/[^a-z0-9]+/gi, '-')} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={title + ': ' + text}
              onPress={() => update(name === 'material' ? { material: v, solidTinted: false } : { [name]: v })}
              style={[s.chip, on && s.chipOn]}>
              <Text style={[s.chipText, on && s.chipTextOn]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{text}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Stepper({ title, name, current, min, max, step, percent = false }) {
  const change = (dir) => update({ [name]: Math.round(Math.max(min, Math.min(max, current + dir * step)) * 100) / 100 });
  return (
    <View style={s.stepper}>
      <Text style={s.stepTitle} numberOfLines={1} maxFontSizeMultiplier={1.2}>{title}</Text>
      <View style={s.stepRow}>
        <Pressable testID={'dev-tuner-' + name + '-minus'} accessibilityRole="button" accessibilityLabel={'Decrease ' + title} onPress={() => change(-1)} style={s.step}>
          <Text style={s.stepText} allowFontScaling={false}>−</Text>
        </Pressable>
        <Text style={s.value} maxFontSizeMultiplier={1.2}>{percent ? Math.round(current * 100) + '%' : current.toFixed(2)}</Text>
        <Pressable testID={'dev-tuner-' + name + '-plus'} accessibilityRole="button" accessibilityLabel={'Increase ' + title} onPress={() => change(1)} style={s.step}>
          <Text style={s.stepText} allowFontScaling={false}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function DevTuner() {
  const o = useSyncExternalStore(subscribe, snapshot, snapshot);
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(null);
  if (!TUNER_ENABLED) return null;
  const current = { ...defaults, ...o };

  const copy = async () => {
    const { solidTinted, ...visible } = current;
    const text = JSON.stringify(visible);
    setCopied((prev) => prev === null ? text : null);
    if (copied === null) {
      try {
        const Clipboard = require('expo-clipboard');
        await Clipboard.setStringAsync(text);
      } catch (_) {
        // The selectable text below remains available if clipboard access fails.
      }
    }
  };

  return (
    <View pointerEvents="box-none" style={[s.root, { top: insets.top + (open ? 4 : 58) }]}>
      {!open ? (
        <Pressable testID="dev-tuner-open" accessibilityRole="button" accessibilityLabel="Open tuner" onPress={() => { setCopied(null); setOpen(true); }} style={s.fab}>
          <Text style={s.icon} allowFontScaling={false}>🎛</Text>
        </Pressable>
      ) : (
        <View testID="dev-tuner-panel" style={s.panel}>
          <View style={s.header}>
            <Text style={s.title} maxFontSizeMultiplier={1.2}>🎛 Thumb</Text>
            <View style={s.actions}>
              <Pressable testID="dev-tuner-reset" accessibilityRole="button" onPress={() => {
                overrides = {};
                listeners.forEach((fn) => fn());
                setCopied(null);
              }} style={s.action}><Text style={s.actionText} maxFontSizeMultiplier={1.2}>Reset</Text></Pressable>
              <Pressable testID="dev-tuner-copy" accessibilityRole="button" onPress={copy} style={s.action}><Text style={s.actionText} maxFontSizeMultiplier={1.2}>Copy values</Text></Pressable>
              <Pressable testID="dev-tuner-close" accessibilityRole="button" accessibilityLabel="Collapse tuner" onPress={() => setOpen(false)} style={s.action}><Text style={s.actionText} maxFontSizeMultiplier={1.2}>Close</Text></Pressable>
            </View>
          </View>
          <Choices title="Material" name="material" current={current.material} options={[['Glass clear', 'clear'], ['Glass regular', 'regular'], ['Solid', 'solid']]} />
          <Choices title="Tint" name="tint" current={current.tint} options={[['None', 'none'], ['White', 'white'], ['Slate', 'slate'], ['Warm', 'warm'], ['Intent', 'intent']]} />
          <View style={s.steppers}>
            <Stepper title="Tint strength" name="strength" current={current.strength} min={0} max={0.6} step={0.1} percent />
            <Stepper title="Lift scale" name="lensScale" current={current.lensScale} min={1} max={1.25} step={0.01} />
            <Stepper title="Magnify label" name="lensMagnify" current={current.lensMagnify} min={1} max={1.3} step={0.02} />
          </View>
          <View style={s.row}>
            <Text style={[s.label, s.intentLabel]}>Intent color on</Text>
            <View style={s.chips}>
              {[['Label only', 'label'], ['Label + thumb tint', 'labelAndThumb'], ['Off', 'off']].map(([text, v]) => {
                const on = current.intentColor === v;
                return (
                  <Pressable key={v} testID={'dev-tuner-intentColor-' + v} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={'Intent color on: ' + text} onPress={() => update({ intentColor: v })} style={[s.chip, { flex: v === 'labelAndThumb' ? 1.8 : v === 'off' ? 0.55 : 1 }, on && s.chipOn]}>
                    <Text style={[s.chipText, on && s.chipTextOn]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{text}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <Choices title="Label" name="activeLabel" current={current.activeLabel} options={[['Default', null], ['Black', '#1C1C1C'], ['Slate', '#475569'], ['Blue', '#1D4ED8'], ['White', '#FFFFFF']]} />
          {copied !== null ? <Text testID="dev-tuner-values" selectable style={s.copyText}>{copied}</Text> : null}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { position: 'absolute', left: 8, right: 8, zIndex: 1000, elevation: 20, alignItems: 'flex-end' },
  fab: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(30,30,36,0.88)', boxShadow: '0 2px 8px rgba(0,0,0,0.2)' },
  icon: { fontSize: 19 },
  panel: { alignSelf: 'stretch', backgroundColor: '#18181B', borderRadius: 16, padding: 10, gap: 8, boxShadow: '0 4px 16px rgba(0,0,0,0.3)' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  title: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 5 },
  action: { backgroundColor: '#3F3F46', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  actionText: { color: '#FFFFFF', fontSize: 11, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  label: { color: '#D4D4D8', fontSize: 11, width: 48 },
  intentLabel: { width: 62 },
  chips: { flex: 1, flexDirection: 'row', gap: 4 },
  chip: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#3F3F46', borderRadius: 999, paddingHorizontal: 1, paddingVertical: 7 },
  chipOn: { backgroundColor: '#FFFFFF' },
  chipText: { color: '#FFFFFF', fontSize: 11 },
  chipTextOn: { color: '#18181B', fontWeight: '700' },
  steppers: { flexDirection: 'row', gap: 6 },
  stepper: { flex: 1, backgroundColor: '#27272A', borderRadius: 10, padding: 5, gap: 3 },
  stepTitle: { color: '#D4D4D8', fontSize: 11, textAlign: 'center' },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  step: { width: 28, height: 28, borderRadius: 8, backgroundColor: '#3F3F46', alignItems: 'center', justifyContent: 'center' },
  stepText: { color: '#FFFFFF', fontSize: 17, lineHeight: 20 },
  value: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  copyText: { color: '#FFFFFF', fontSize: 11, backgroundColor: '#27272A', padding: 6, borderRadius: 8, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
});
