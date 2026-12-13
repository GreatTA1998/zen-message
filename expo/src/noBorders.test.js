import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';

// Borders are a design smell here: surfaces are told apart by fill, Liquid Glass and spacing. Only the uses below may stay.
// A whole-file entry is a legacy screen that has not been restyled yet; shrink this list, never grow it.
const LEGACY = ['LoginView.js', 'OnboardingView.js', 'PlusView.js', 'FriendRequestView.js', 'boot.js', 'DrawModal.js'];
// Per-line entries: [file, line pattern, why].
const STRUCTURAL = [
  ['ChatScreen.js', /borderBottomWidth: StyleSheet\.hairlineWidth/, 'single hairline under the glass header'],
  ['ContactStrip.js', /\bcontact(On)?:/, '2px active-chat underline on the glass edge'],
  ['ComposerFooter.js', /\bintent(Word|On):/, '2px active intent underline'],
  ['ThreadMessage.js', /tailFill/, 'bubble tail is a CSS triangle'],
];
const BORDER = /\bborder(?:Top|Bottom|Left|Right|Start|End)?(?:Width|Color|Style)\b/;
const RESET = /\bborder\w*Width:\s*0\b/;

export function borderHits(file, source) {
  return source.split('\n').flatMap((text, i) => {
    if (!BORDER.test(text) || RESET.test(text) || /^\s*\/\//.test(text)) return [];
    if (LEGACY.includes(file) || STRUCTURAL.some(([f, re]) => f === file && re.test(text))) return [];
    return [{ file, line: i + 1, text: text.trim().slice(0, 120) }];
  });
}

test('no new borders: only the allowlisted structural uses may set border width/color/style', () => {
  const dir = new URL('./', import.meta.url);
  const hits = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js')).flatMap((f) => borderHits(f, readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(hits, [], 'Border found. Use fill, Liquid Glass (GlassPill) or spacing instead:\n' + hits.map((h) => h.file + ':' + h.line + '  ' + h.text).join('\n'));
});

test('border guard catches a new border and ignores resets', () => {
  assert.equal(borderHits('X.js', "a: { borderWidth: 1, borderColor: ink },\nb: { borderTopWidth: 0 },").length, 1);
  assert.equal(borderHits('X.js', 'c: { borderBottomColor: ink }').length, 1);
  assert.equal(borderHits('X.js', 'd: { borderRadius: 8, borderCurve: "continuous" }').length, 0);
  assert.equal(borderHits('ThreadMessage.js', 'tailFill: { borderRightWidth: 16 }').length, 0);
});
