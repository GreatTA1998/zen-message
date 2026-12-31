import { ATTACH_VIDEO_FILE_ENABLED } from './attachments.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_REACTIONS,
  collectChatStickers,
  collectOwnDrawings,
  collectPeerChatStickers,
  mergeStickerLists,
  isReactionValue,
  isStickerRef,
  isStickerSaved,
  mergeSavedAndChatStickers,
  nextReactionMap,
  patchSavedStickers,
  reactionEntries,
  stickerDoc,
  stickerDocId,
} from './stickers.js';

const R1 = 'zen-media:media/07/draw1-s.png';
const R2 = 'zen-media:media/42/draw2-s.png';
const R3 = 'zen-media:media/07/draw3-s.webp';

test('sticker refs and doc IDs validate mediaRef and stay deterministic', () => {
  assert.equal(isStickerRef(R1), true);
  assert.equal(isStickerRef('data:image/png;base64,AA=='), false);
  assert.equal(isStickerRef(''), false);
  assert.equal(stickerDocId(R1), 'media_07_draw1-s.png');
  assert.equal(stickerDocId('bad'), null);
  assert.deepEqual(stickerDoc({ ref: R1, createdAt: 500 }), { ref: R1, createdAt: 500 });
  assert.equal(stickerDoc({ ref: 'data:image/png;base64,AA==' }), null);
});

test('collectChatStickers auto-collects unique drawings newest first with zero migration', () => {
  const msgs = [
    { id: '1', body: 'hi', createdAt: 100 },
    { id: '2', sticker: R1, createdAt: 200 },
    { id: '3', photo: 'zen-media:media/07/p1-p.jpg', createdAt: 250 },
    { id: '4', sticker: R2, createdAt: 300 },
    { id: '5', sticker: R1, createdAt: 400 },
    { id: '6', sticker: R3, createdAt: 350 },
  ];
  assert.deepEqual(collectChatStickers(msgs), [
    { ref: R1, createdAt: 400 },
    { ref: R3, createdAt: 350 },
    { ref: R2, createdAt: 300 },
  ]);
});

test('mergeSavedAndChatStickers puts saved first and deduplicates', () => {
  const saved = [{ ref: R2, createdAt: 900 }];
  const chat = [{ ref: R1, createdAt: 400 }, { ref: R2, createdAt: 300 }];
  assert.deepEqual(
    mergeSavedAndChatStickers(saved, chat).map((x) => x.ref),
    [R2, R1],
  );
  assert.equal(isStickerSaved(saved, R2), true);
  assert.equal(isStickerSaved(saved, R1), false);
});

test('patchSavedStickers toggles optimistically without mutating', () => {
  const start = [{ ref: R1, createdAt: 10 }];
  const added = patchSavedStickers(start, R2, true, 20);
  assert.deepEqual(added.map((x) => x.ref), [R2, R1]);
  assert.deepEqual(start.map((x) => x.ref), [R1]);
  const dedup = patchSavedStickers(added, R2, true, 30);
  assert.equal(dedup.length, 2);
  const removed = patchSavedStickers(added, R2, false);
  assert.deepEqual(removed.map((x) => x.ref), [R1]);
});

test('reaction validation, toggling, and pill grouping', () => {
  assert.equal(DEFAULT_REACTIONS.includes('❤️'), true);
  assert.equal(isReactionValue('❤️'), true);
  assert.equal(isReactionValue('👍🏽'), true);
  assert.equal(isReactionValue(R1), true);
  assert.equal(isReactionValue('zen-media:not-valid'), false);
  assert.equal(isReactionValue('   '), false);
  assert.equal(isReactionValue('x'.repeat(33)), false);

  const m0 = {};
  const m1 = nextReactionMap(m0, '07', '❤️');
  assert.deepEqual(m1, { '07': '❤️' });
  assert.deepEqual(m0, {});
  const m2 = nextReactionMap(m1, '42', '❤️');
  const m3 = nextReactionMap(m2, '99', R1);
  const entries = reactionEntries(m3, '07');
  assert.equal(entries.length, 2);
  assert.equal(entries[0].value, '❤️');
  assert.equal(entries[0].isSticker, false);
  assert.equal(entries[0].count, 2);
  assert.equal(entries[0].mine, true);
  assert.deepEqual([...entries[0].uids].sort(), ['07', '42']);
  assert.deepEqual(entries[1], { value: R1, isSticker: true, count: 1, mine: false, uids: ['99'] });
  // Switch reaction
  const m4 = nextReactionMap(m3, '07', R2);
  assert.equal(m4['07'], R2);
  // Tap same reaction removes it
  const m5 = nextReactionMap(m4, '07', R2);
  assert.equal('07' in m5, false);
});

test('UI wiring: Messenger hold menu, Copy, Save sticker, StickerTray, and active delivery mode', () => {
  const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const menu = src('./MessageActions.js');
  const screen = src('./ChatScreen.js');
  const composer = src('./ComposerFooter.js');
  const tray = src('./StickerTray.js');
  const rules = src('../../firestore.rules');

  assert.match(menu, /ReactionStrip/);
  assert.match(menu, /id: 'message-copy', label: 'Copy', icon: 'copy'/);
  assert.match(menu, /id: 'message-save-sticker', label: 'Save sticker'/);
  assert.match(menu, /id: 'message-remove-sticker', label: 'Remove sticker'/);
  assert.match(menu, /id: 'message-reply', label: 'Reply'/);

  assert.match(composer, /id: 'attach-stickers', label: 'Stickers', icon: 'smile'/);
  assert.doesNotMatch(composer, /stickers-button/);
  assert.match(composer, /attachButton: \{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' \}/);
  assert.doesNotMatch(composer, /attachButtonOn/);
  assert.match(composer, /onIntentChange/);
  assert.match(tray, /Saved/);
  assert.match(tray, /From this chat/);
  assert.match(screen, /Clipboard\.setStringAsync/);
  assert.match(screen, /<StickerTray/);
  assert.match(screen, /photo-viewer-save-sticker/);
  assert.match(screen, /composerIntentRef\.current\.intent/);

  assert.match(rules, /match \/stickers\/\{s\}/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(\['reactions'\]\)/);
});

const A1 = 'zen-media:media/07/own-a-s.jpg';
const A2 = 'zen-media:media/07/own-b-s.png';
const B1 = 'zen-media:media/42/peer-b-s.png';
const C1 = 'zen-media:media/55/peer-c-s.png';

test('own drawings are collected across chats, peer drawings only from the open chat, deduplicated by ref', () => {
  const chatB = [
    { id: 'b1', from: '07', sticker: A2, createdAt: 50 },
    { id: 'b2', from: '42', sticker: B1, createdAt: 40 },
    { id: 'b3', from: '42', sticker: A1, createdAt: 30 }, // peer re-sent my drawing: still counted once via own list
  ];
  const chatC = [
    { id: 'c1', from: '07', sticker: A1, createdAt: 20 },
    { id: 'c2', from: '07', sticker: A1, createdAt: 25 },
    { id: 'c3', from: '55', sticker: C1, createdAt: 60 },
    { id: 'c4', from: '07', body: 'text only', createdAt: 70 },
  ];
  const own = collectOwnDrawings([...chatB, ...chatC], '07');
  assert.deepEqual(own.map((x) => x.ref), [A2, A1]);
  assert.deepEqual(collectPeerChatStickers(chatB, '07').map((x) => x.ref), [B1, A1]);
  // Open chat C: quick list = saved + own (all chats) + peer drawings from C, each ref once.
  const quick = mergeStickerLists([[], own, collectPeerChatStickers(chatC, '07')]);
  assert.deepEqual(quick.map((x) => x.ref), [A2, A1, C1]);
  // A saved drawing that is also one of my own drawings is not repeated.
  assert.deepEqual(mergeStickerLists([[{ ref: A1, createdAt: 1 }], own, collectPeerChatStickers(chatC, '07')]).map((x) => x.ref), [A1, A2, C1]);
});

test('a brand-new own drawing still in the outbox joins immediately; local rows count as own', () => {
  const pending = [{ id: 'local-1', direction: 'out', sticker: 'data:image/jpeg;base64,AAAA', createdAt: 90 }];
  const rows = [{ id: 'x', _out: true, sticker: A2, createdAt: 10 }, { id: 'y', direction: 'in', sticker: B1, createdAt: 20 }];
  assert.deepEqual(collectOwnDrawings([...pending, ...rows], '07').map((x) => x.ref), ['data:image/jpeg;base64,AAAA', A2]);
  assert.deepEqual(collectPeerChatStickers(rows, '07').map((x) => x.ref), [B1]);
});


test('attach menu: Draw lives in Stickers when Stickers is available, otherwise stays in the menu', async () => {
  const { runInNewContext } = await import('node:vm');
  const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const composer = src('./ComposerFooter.js');
  const block = composer.match(/const attachItems = \[[\s\S]*?\n  \];/);
  assert.ok(block, 'attach menu items exist');
  for (const platform of ['ios', 'web', 'android']) {
    const drawEnabled = platform !== 'android';
    for (const hasStickers of [true, false]) {
      let drew = false;
      const items = runInNewContext(block[0] + '\nattachItems', {
        drawEnabled, onOpenStickers: hasStickers ? () => {} : null,
        onAttachMenu: null, testID: 'composer', Keyboard: { dismiss() {} },
        setDrawOpen: (open) => { drew = open; }, attach() {}, ATTACH_VIDEO_FILE_ENABLED,
      });
      const expected = hasStickers ? ['Camera', 'Photos & Videos', 'File', 'Stickers']
        : [...(drawEnabled ? ['Draw'] : []), 'Camera', 'Photos & Videos', 'File'];
      assert.deepEqual(Array.from(items, (item) => item.label), expected, platform + ' stickers=' + hasStickers);
      if (!hasStickers && drawEnabled) {
        items[0].onPress();
        assert.equal(drew, true);
      }
    }
  }
  assert.match(composer, /const drawEnabled = Platform\.OS !== 'android'/);
  assert.match(src('./StickerTray.js'), /testID="sticker-tray-draw"/);
  assert.match(src('./ChatScreen.js'), /onDraw=\{\(\) => \{ setStickerTray\(null\); setDrawRequest/);
});
