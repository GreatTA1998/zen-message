import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  applyContactOrder,
  archiveTimestamp,
  filterAndOrderContacts,
  isContactArchived,
  latestInboundByContact,
  moveContact,
  normalizeArchivedMap,
  normalizeIdList,
  reorderIds,
  siblingShiftForIndex,
  staleArchivedIds,
  targetIndexFromLayouts,
  clampScrollX,
  edgeScrollStep,
} from './contactOrder.js';

const src = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('applyContactOrder preserves custom order, appends new contacts, and drops removed IDs', () => {
  const live = [{ id: '10' }, { id: '20' }, { id: '30' }, { id: '40' }];
  const ordered = applyContactOrder(live, ['30', '999', '10']);
  assert.deepEqual(ordered.map((c) => c.id), ['30', '10', '20', '40']);
});

test('applyContactOrder handles empty order and normalizes legacy/case IDs', () => {
  const live = [{ id: 'abc' }, { id: '12' }];
  assert.deepEqual(applyContactOrder(live, []).map((c) => c.id), ['abc', '12']);
  assert.deepEqual(applyContactOrder(live, ['12', 'ABC']).map((c) => c.id), ['12', 'abc']);
});

test('moveContact and reorderIds move items without mutating the input array', () => {
  const list = [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }];
  assert.deepEqual(moveContact(list, 0, 2).map((c) => c.id), ['2', '3', '1', '4']);
  assert.deepEqual(moveContact(list, 3, 1).map((c) => c.id), ['1', '4', '2', '3']);
  assert.deepEqual(list.map((c) => c.id), ['1', '2', '3', '4']);
  assert.deepEqual(reorderIds(list, 2, 0), ['3', '1', '2', '4']);
  assert.deepEqual(moveContact(list, -1, 2).map((c) => c.id), ['1', '2', '3', '4']);
  assert.deepEqual(moveContact(list, 1, 9).map((c) => c.id), ['1', '2', '3', '4']);
});

test('archive hides a contact until a strictly newer inbound message arrives', () => {
  const inbound = latestInboundByContact([
    { contactId: '10', direction: 'in', createdAt: 1000 },
    { contactId: '10', direction: 'out', createdAt: 5000 },
    { contactId: '20', direction: 'in', createdAt: 2000 },
  ]);
  assert.deepEqual(inbound, { 10: 1000, 20: 2000 });

  // Archiving at now=900 clamps to latest inbound (1000) so the already-seen message does not auto-unarchive.
  const at10 = archiveTimestamp('10', inbound, 900);
  assert.equal(at10, 1000);
  const archived = { 10: at10, 20: 1500 };

  assert.equal(isContactArchived('10', archived, inbound), true);
  // Contact 20 received an inbound message at 2000 > archivedAt 1500 -> auto-unarchived.
  assert.equal(isContactArchived('20', archived, inbound), false);
  assert.equal(isContactArchived('30', archived, inbound), false);
  assert.deepEqual(staleArchivedIds(archived, inbound), ['20']);

  const visible = filterAndOrderContacts(
    [{ id: '10' }, { id: '20' }, { id: '30' }],
    { order: ['30', '20', '10'], archived, latestInbound: inbound },
  );
  assert.deepEqual(visible.map((c) => c.id), ['30', '20']);
});

test('normalizers drop invalid persisted values cleanly', () => {
  assert.deepEqual(normalizeIdList([' 10 ', '10', '', null, 'g101']), ['10', 'G101']);
  assert.deepEqual(normalizeArchivedMap({ ' 10 ': 1234, bad: -5, nan: 'x' }), { 10: 1234 });
});

test('targetIndexFromLayouts and siblingShiftForIndex preview slot swaps accurately', () => {
  const layouts = [
    { x: 12, width: 52 },
    { x: 74, width: 52 },
    { x: 136, width: 52 },
    { x: 198, width: 52 },
  ];
  // Dragging slot 0 right across slot 1 and 2
  assert.equal(targetIndexFromLayouts(0, 0, layouts), 0);
  assert.equal(targetIndexFromLayouts(0, 70, layouts), 1);
  assert.equal(targetIndexFromLayouts(0, 130, layouts), 2);
  assert.equal(targetIndexFromLayouts(0, 250, layouts), 3);
  // Dragging slot 2 left across slot 1 and 0
  assert.equal(targetIndexFromLayouts(2, 0, layouts), 2);
  assert.equal(targetIndexFromLayouts(2, -70, layouts), 1);
  assert.equal(targetIndexFromLayouts(2, -140, layouts), 0);

  // Sibling shifts when dragging 0 -> 2: slots 1 and 2 shift left (-62)
  assert.equal(siblingShiftForIndex(0, 0, 2, 62), 0);
  assert.equal(siblingShiftForIndex(1, 0, 2, 62), -62);
  assert.equal(siblingShiftForIndex(2, 0, 2, 62), -62);
  assert.equal(siblingShiftForIndex(3, 0, 2, 62), 0);
  // Sibling shifts when dragging 3 -> 1: slots 1 and 2 shift right (+62)
  assert.equal(siblingShiftForIndex(0, 3, 1, 62), 0);
  assert.equal(siblingShiftForIndex(1, 3, 1, 62), 62);
  assert.equal(siblingShiftForIndex(2, 3, 1, 62), 62);
  assert.equal(siblingShiftForIndex(3, 3, 1, 62), 0);
});

test('ContactStrip and ChatScreen wire Archive action and hold-and-drag reorder without Firestore schema changes', () => {
  const screen = src('./ChatScreen.js'), strip = src('./ContactStrip.js'), sheet = src('./GroupSheet.js');
  assert.match(screen, /id: 'contact-archive', label: 'Archive'/);
  assert.match(screen, /onReorder={reorderContacts}/);
  assert.match(sheet, /testID="group-archive"/);
  assert.match(strip, /scrollEnabled={scrollEnabled}/);
  assert.match(strip, /DRAG_THRESHOLD/);
});

test('edgeScrollStep: zero in the middle, proportional near edges, clamped at scroll bounds', () => {
  const base = { viewportWidth: 400, contentWidth: 1000, scrollX: 200 };
  assert.equal(edgeScrollStep({ ...base, localX: 200 }), 0);
  assert.equal(edgeScrollStep({ ...base, localX: 56 }), 0);
  assert.equal(edgeScrollStep({ ...base, localX: 344 }), 0);
  // Halfway into each 56px edge zone -> half of maxStep (12)
  assert.equal(edgeScrollStep({ ...base, localX: 28 }), -6);
  assert.equal(edgeScrollStep({ ...base, localX: 372 }), 6);
  // Fully at / past the edge -> maxStep
  assert.equal(edgeScrollStep({ ...base, localX: 0 }), -12);
  assert.equal(edgeScrollStep({ ...base, localX: -20 }), -12);
  assert.equal(edgeScrollStep({ ...base, localX: 400 }), 12);
  assert.equal(edgeScrollStep({ ...base, localX: 430 }), 12);
  // Bounds: no scrolling left at scrollX = 0, none right at scrollX = maxScroll (600)
  assert.equal(edgeScrollStep({ ...base, scrollX: 0, localX: 10 }), 0);
  assert.equal(edgeScrollStep({ ...base, scrollX: 600, localX: 390 }), 0);
  // Step never exceeds the remaining scroll distance
  assert.equal(edgeScrollStep({ ...base, scrollX: 3, localX: 0 }), -3);
  assert.equal(edgeScrollStep({ ...base, scrollX: 597, localX: 400 }), 3);
  // Still scrollable toward the other direction at a bound
  assert.equal(edgeScrollStep({ ...base, scrollX: 0, localX: 400 }), 12);
  assert.equal(edgeScrollStep({ ...base, scrollX: 600, localX: 0 }), -12);
  // Content fits in the viewport: never scroll
  assert.equal(edgeScrollStep({ viewportWidth: 400, contentWidth: 380, scrollX: 0, localX: 0 }), 0);
  assert.equal(edgeScrollStep({ viewportWidth: 400, contentWidth: 400, scrollX: 0, localX: 399 }), 0);
  // Invalid input
  assert.equal(edgeScrollStep(), 0);
  assert.equal(edgeScrollStep({ ...base, localX: NaN }), 0);
});

test('clampScrollX keeps offsets within [0, maxScroll]', () => {
  assert.equal(clampScrollX(-5, 400, 1000), 0);
  assert.equal(clampScrollX(250, 400, 1000), 250);
  assert.equal(clampScrollX(900, 400, 1000), 600);
  assert.equal(clampScrollX(50, 400, 300), 0);
});


test('active contact island fits measured names, keeps the base width for short names, and caps only very long names', async () => {
  const { activeContactGeometry, contactScrollX } = await import('./contactGeometry.js');
  const shared = { screenWidth: 402, baseWidth: 54, islandInsetX: 6 };
  for (const textWidth of [0, 25, 46]) {
    assert.deepEqual(activeContactGeometry({ ...shared, textWidth }), { width: 54, labelWidth: 46, truncated: false });
  }
  assert.deepEqual(activeContactGeometry({ ...shared, textWidth: 58 }), { width: 58 + 20 - 12, labelWidth: 58, truncated: false });
  const medium = activeContactGeometry({ ...shared, textWidth: 110.4 });
  assert.deepEqual(medium, { width: 111 + 20 - 12, labelWidth: 111, truncated: false });
  const cap = Math.floor(402 * 0.6);
  const long = activeContactGeometry({ ...shared, textWidth: 500 });
  assert.deepEqual(long, { width: cap - 12, labelWidth: cap - 20, truncated: true });

  const strip = { viewportWidth: 402, contentWidth: 900, islandInsetX: 6, edgeInsetX: 12 };
  assert.equal(contactScrollX({ ...strip, x: 18, width: medium.width, scrollX: 100 }), 0);
  assert.equal(contactScrollX({ ...strip, x: 400, width: medium.width, scrollX: 0 }), 400 + medium.width + 6 + 12 - 402);
  assert.equal(contactScrollX({ ...strip, x: 146, width: medium.width, scrollX: 100 }), 100);
  assert.equal(contactScrollX({ ...strip, x: 780, width: medium.width, scrollX: 0 }), 498);
});

test('inactive names use the full column pitch and widen only when needed', async () => {
  const { inactiveContactGeometry } = await import('./contactGeometry.js');
  const shared = { screenWidth: 402, baseWidth: 54, gap: 10, namePadX: 4 };
  for (const textWidth of [0, 25, 50, 55.2, 56]) {
    assert.deepEqual(inactiveContactGeometry({ ...shared, textWidth }), { width: 54, labelWidth: 56, truncated: false });
  }
  assert.deepEqual(inactiveContactGeometry({ ...shared, textWidth: 56.3 }), { width: 55, labelWidth: 57, truncated: false });
  assert.deepEqual(inactiveContactGeometry({ ...shared, textWidth: 120 }), { width: 118, labelWidth: 120, truncated: false });
  const cap = Math.floor(402 * 0.6);
  assert.deepEqual(inactiveContactGeometry({ ...shared, textWidth: 500 }), { width: cap - 10, labelWidth: cap - 8, truncated: true });
});
