import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { DEFAULT_AVATAR_COUNT, assignContactAvatars, avatarSeed, defaultAvatarIndex } from './defaultAvatarPick.js';

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('nine default avatar files exist, are small square-ish JPEGs, and are statically required', () => {
  const DEFAULT_AVATAR_NAMES = ['hills', 'wave', 'blossom', 'ginkgo', 'pebbles', 'moon', 'tea', 'koi', 'pine'];
  assert.equal(DEFAULT_AVATAR_COUNT, 9);
  assert.match(src('./defaultAvatars.js'), /export const defaultAvatarFor = \(seed\) => DEFAULT_AVATARS\[defaultAvatarIndex\(seed\)\];/);
  const mod = src('./defaultAvatars.js');
  for (const n of DEFAULT_AVATAR_NAMES) {
    const url = new URL(`../assets/avatars/${n}.jpg`, import.meta.url);
    assert.ok(existsSync(url), n);
    const buf = readFileSync(url);
    assert.equal(buf[0], 0xff); assert.equal(buf[1], 0xd8);
    assert.ok(statSync(url).size < 20 * 1024, `${n} too large`);
    assert.ok(mod.includes(`require('../assets/avatars/${n}.jpg')`), `${n} must be a static require`);
  }
});

test('defaultAvatarFor is deterministic and always one of the nine assets, for any input', () => {
  const inputs = ['42', 'G2000', 'dennis@example.com', '台中家', 'あい', '김민', '', ' ', null, undefined, 0, 123, '🙂', 'a'.repeat(5000)];
  for (const s of inputs) {
    const i = defaultAvatarIndex(s);
    assert.equal(i, defaultAvatarIndex(s));
    assert.ok(i >= 0 && i < 9, `${String(s)} -> ${i}`);
  }
});

test('sample contacts spread across the pictures, and neighbouring numeric ids differ', () => {
  const ids = ['Dennis', 'Hola', '台中家', 'zjf', 'Elton', '55', '42', 'G2000', 'Mary', 'Ken', 'Amy', 'Leo'].map((n, i) => String(i + 1) + n);
  const used = new Set(ids.map(defaultAvatarIndex));
  assert.ok(used.size >= 6, `only ${used.size} distinct pictures for ${ids.length} contacts`);
  const numeric = Array.from({ length: 60 }, (_, i) => defaultAvatarIndex(String(i + 1)));
  assert.ok(new Set(numeric).size === 9, 'all nine pictures appear across ids 1..60');
  let same = 0;
  for (let i = 1; i < numeric.length; i += 1) if (numeric[i] === numeric[i - 1]) same += 1;
  assert.ok(same <= 12, `${same} adjacent ids share a picture`);
});

test('avatarSeed prefers the id, falls back to the name', () => {
  assert.equal(avatarSeed('42', 'Dennis'), '42');
  assert.equal(avatarSeed('', 'Dennis'), 'Dennis');
  assert.equal(avatarSeed(undefined, undefined), '');
});

test('PersonAvatar shows the default picture instead of initials when there is no custom photo', () => {
  const c = src('./contacts.js');
  assert.match(c, /defaultAvatarFor\(avatarSeed\(id, name\)\)/);
  assert.doesNotMatch(c, /avatarGlyph/);
});

test('assignContactAvatars prevents duplicate default avatars within the visible contact strip window', () => {
  // Find 6 ids that all hash to the exact same preferred avatar index (worst-case collision like moon-moon-moon)
  const target = defaultAvatarIndex('MEI');
  const colliding = [];
  for (let i = 0; colliding.length < 6; i += 1) {
    const id = 'USER' + i;
    if (defaultAvatarIndex(id) === target) colliding.push({ id, firstName: 'Person ' + i });
  }
  const assigned = assignContactAvatars(colliding);
  const picks = colliding.map((c) => assigned[c.id]);
  assert.equal(new Set(picks).size, 6, 'all 6 visible contacts must receive distinct avatars');
  // Deterministic across repeated calls
  assert.deepEqual(assignContactAvatars(colliding), assigned);
  // Contacts with custom avatar photos are skipped and do not reserve a default slot
  const withCustom = [{ id: colliding[0].id, firstName: 'Photo', avatar: 'https://example.com/a.jpg' }, ...colliding.slice(1)];
  const assignedCustom = assignContactAvatars(withCustom);
  assert.equal(assignedCustom[colliding[0].id], undefined);
  assert.equal(assignedCustom[colliding[1].id], target);
});
