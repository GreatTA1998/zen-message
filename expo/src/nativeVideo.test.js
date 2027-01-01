import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

test('native video player is loaded only behind the native capability check', () => {
  const open = read('./openAttachment.js');
  const loader = open.slice(open.indexOf('export function nativeVideoPlayer'));
  const guard = loader.indexOf("if (Platform.OS === 'web' || !canPlayVideoInline()) return null;");
  const load = loader.indexOf("require('./NativeVideoPlayer')");
  assert.ok(guard >= 0 && load > guard);
  assert.ok(open.includes("requireOptionalNativeModule?.('ExpoVideo')"));
  const bubble = read('./FileAttachmentBubble.js');
  assert.ok(!bubble.includes("from './NativeVideoPlayer'") && !bubble.includes("from 'expo-video'"));
  assert.ok(bubble.includes('const NativeVideoPlayer = nativeVideoPlayer()'));
  assert.ok(bubble.includes('if (!NativeVideoPlayer) return <FileCard'));
});
