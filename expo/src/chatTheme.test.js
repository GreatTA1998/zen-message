import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { readFileSync } from 'node:fs';
import { avatarTone } from './people.js';

let scheme = 'light';
await mock.module('react-native', { namedExports: { Platform: { OS: 'ios' }, useColorScheme: () => scheme } });
const { light, useTheme } = await import('./chatTheme.js');

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const full = (hex) => (hex.length === 4 ? '#' + [...hex.slice(1)].map((c) => c + c).join('') : hex);

test('theme follows the device color scheme and falls back to light', () => {
  scheme = 'light';
  assert.equal(useTheme().mode, 'light');
  assert.equal(useTheme().paper, '#fff');
  scheme = 'dark';
  assert.equal(useTheme().mode, 'dark');
  assert.notEqual(useTheme().paper, light.paper);
  scheme = null;
  assert.equal(useTheme().mode, 'light');
});

test('styles are built once per theme and rebuilt when the scheme flips', () => {
  let built = 0;
  const make = ({ ink }) => { built += 1; return { text: { color: ink } }; };
  scheme = 'light';
  const first = useTheme(make).styles;
  assert.equal(useTheme(make).styles, first);
  assert.equal(first.text.color, light.ink);
  scheme = 'dark';
  const second = useTheme(make).styles;
  assert.notEqual(second, first);
  assert.equal(useTheme(make).styles, second);
  assert.equal(built, 2);
});

test('both palettes keep text legible on every surface', () => {
  for (const mode of ['light', 'dark']) {
    scheme = mode;
    const t = useTheme();
    for (const bg of [t.paper, t.well, t.zen]) assert.ok(ratio(full(t.ink), full(bg)) >= 7, `${mode} ink on ${bg}`);
    assert.ok(ratio(full(t.quiet), full(t.paper)) >= 4.5, `${mode} quiet text`);
    assert.ok(ratio(full(t.alert), full(t.paper)) >= 4.5, `${mode} alert text`);
    assert.ok(ratio(full(t.faint), full(t.paper)) >= 3, `${mode} placeholder`);
  }
});

test('dark avatars swap the pastel and ink tones', () => {
  const day = avatarTone('ab');
  assert.deepEqual(avatarTone('ab', true), { bg: day.fg, fg: day.bg });
});

test('the app opts in to automatic appearance on iOS and Android', () => {
  const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo;
  assert.equal(app.userInterfaceStyle, 'automatic');
  assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).dependencies['expo-system-ui'] != null, true);
  assert.match(readFileSync(new URL('../App.js', import.meta.url), 'utf8'), /<StatusBar style="auto" \/>/);
});

test('dark mode is Midnight Slate & Twilight Blue, with no forest-green zen', () => {
  scheme = 'dark';
  const { ink, paper, well, bubble, zen, scheduled, quiet, faint } = useTheme();
  assert.deepEqual({ ink, paper, well, bubble, zen, scheduled, quiet, faint }, { ink: '#F2F4F8', paper: '#0E1117', well: '#1A1F2B', bubble: '#1F2430', zen: '#1B2B44', scheduled: '#2A233A', quiet: '#9AA3B5', faint: '#6B7486' });
  scheme = 'light';
  assert.equal(useTheme().zen, '#d8eee2');
});
