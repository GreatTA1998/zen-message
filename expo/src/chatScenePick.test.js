import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, statSync } from 'node:fs';
import { CHAT_SCENES, CHAT_SCENE_COUNT, chatSceneForId, chatSceneIndex } from './chatScenePick.js';

test('chatSceneIndex is deterministic, case-insensitive, and covers all 6 scenes', () => {
  assert.equal(CHAT_SCENE_COUNT, 6);
  assert.equal(chatSceneIndex('hola'), chatSceneIndex('HOLA'));
  assert.equal(chatSceneIndex('  dennis '), chatSceneIndex('DENNIS'));
  assert.equal(chatSceneIndex(''), 0);
  assert.equal(chatSceneIndex(null), 0);
  const seen = new Set();
  for (let i = 0; i < 60; i += 1) seen.add(chatSceneIndex('chat-' + i));
  assert.equal(seen.size, CHAT_SCENE_COUNT);
});

test('every scene has an optimized JPEG asset', () => {
  for (const scene of CHAT_SCENES) {
    const file = new URL('../assets/scenes/' + scene.id + '.jpg', import.meta.url);
    assert.ok(existsSync(file), 'missing scene asset: ' + scene.id + '.jpg');
    assert.ok(statSync(file).size < 160_000, 'scene asset too large: ' + scene.id + '.jpg');
  }
  assert.equal(chatSceneForId('HOLA').id, CHAT_SCENES[chatSceneIndex('HOLA')].id);
});

test('every scene has an optimized dark-mode JPEG asset', () => {
  for (const scene of CHAT_SCENES) {
    const file = new URL('../assets/scenes/' + scene.id + '-dark.jpg', import.meta.url);
    assert.ok(existsSync(file), 'missing dark scene asset: ' + scene.id + '-dark.jpg');
    assert.ok(statSync(file).size < 160_000, 'dark scene asset too large: ' + scene.id + '-dark.jpg');
  }
});
