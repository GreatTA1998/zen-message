import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCropDrag, clampCrop, hasDrawnInk } from './stickerExport.js';

test('hasDrawnInk needs at least two points in a stroke', () => {
  assert.equal(hasDrawnInk([]), false);
  assert.equal(hasDrawnInk([[], [{ x: 0, y: 0 }]]), false);
  assert.equal(hasDrawnInk([[{ x: 0, y: 0 }, { x: 1, y: 1 }]]), true);
});

test('clampCrop stays on canvas', () => {
  assert.deepEqual(clampCrop({ x: 90, y: 70, width: 40, height: 30 }, 100, 80), { x: 60, y: 50, width: 40, height: 30 });
  assert.deepEqual(clampCrop({ x: 0, y: 0, width: 200, height: 150 }, 100, 80), {
    x: 0,
    y: 0,
    width: 100,
    height: 80,
  });
});

test('applyCropDrag moves and resizes within the canvas', () => {
  const start = { x: 20, y: 20, width: 60, height: 60 };
  assert.deepEqual(applyCropDrag(start, 'move', 10, -5, 200, 200), { x: 30, y: 15, width: 60, height: 60 });
  assert.deepEqual(applyCropDrag(start, 'se', 10, 10, 200, 200), { x: 20, y: 20, width: 70, height: 70 });
  assert.equal(applyCropDrag(start, 'nw', 50, 50, 200, 200).width >= 48, true);
  // East/south against the canvas edge must not slide the opposite edge.
  assert.deepEqual(applyCropDrag({ x: 150, y: 150, width: 40, height: 40 }, 'e', 100, 0, 200, 200), {
    x: 150,
    y: 150,
    width: 50,
    height: 40,
  });
  assert.deepEqual(applyCropDrag({ x: 150, y: 150, width: 40, height: 40 }, 's', 0, 100, 200, 200), {
    x: 150,
    y: 150,
    width: 40,
    height: 50,
  });
});

test('exportScale caps drawings at 2 output pixels per point', async () => {
  const { exportScale } = await import('./stickerExport.js');
  assert.equal(exportScale(3), 2 / 3);
  assert.equal(exportScale(2), 1);
  assert.equal(exportScale(1), 1);
  assert.equal(exportScale(undefined), 1);
});

test('captureWithinCap falls back to JPEG when the PNG is over the message cap', async () => {
  const { captureWithinCap } = await import('./stickerExport.js');
  const calls = [];
  const uri = await captureWithinCap(async (o) => { calls.push(o.format); return o.format === 'png' ? 'A'.repeat(50) : 'B'.repeat(10); }, { maxBase64: 20 });
  assert.deepEqual(calls, ['png', 'jpg']);
  assert.equal(uri, `data:image/jpeg;base64,${'B'.repeat(10)}`);
  assert.equal(await captureWithinCap(async () => 'A'.repeat(50), { maxBase64: 20 }), null);
  assert.equal(await captureWithinCap(async () => 'QUJD'), 'data:image/png;base64,QUJD');
});
