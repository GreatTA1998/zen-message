import { SEND_TIMEOUT_MS, withTimeout } from './timeout.js';
/** FIFO outbox (#81). Queue JSON never stores data-URLs — media is side-stored by id. */
export function mergeOutbox(disk, memory) {
  const map = new Map();
  for (const item of disk || []) if (item?.id) map.set(item.id, item);
  for (const item of memory || []) if (item?.id) map.set(item.id, item);
  return [...map.values()];
}
export const slimOutboxItem = ({ photo, sticker, hasPhoto, hasSticker, ...rest }) => ({ ...rest, photo: null, sticker: null });
const isData = (v) => typeof v === 'string' && v.startsWith('data:image/');
const PERMANENT = new Set(['message_invalid', 'person_not_found', 'INVALID_ARGUMENT']);
const SIZE_RE = /longer than 1048487|exceeds the maximum size allowed|invalid document/i;
/** The server rejected this exact payload; resending it unchanged cannot succeed. */
export const isPermanentSendError = (error) => PERMANENT.has(error?.code) || SIZE_RE.test(String(error?.message || ''));
const sendTimeout = () => { const e = new Error('send_timeout'); e.code = 'send_timeout'; return e; };
const hasContent = (row) => Boolean(row && ((typeof row.body === 'string' && row.body.trim()) || row.photo || row.sticker));
export function createOutbox({ load, save, send, media, onChange = () => {}, timeoutMs = SEND_TIMEOUT_MS }) {
  let items = [], gate = Promise.resolve(), busy = false;
  const setItems = (next) => { items = next; onChange(items); };
  const persist = (next) => {
    const prev = items; setItems(next);
    const write = gate.then(async () => {
      const keep = new Set(next.map((row) => row.id));
      for (const row of prev) if (!keep.has(row.id)) await media.remove(row.id);
      for (const row of next) {
        if (row.photo || row.sticker) await media.put(row.id, { photo: row.photo || null, sticker: row.sticker || null });
        else await media.remove(row.id);
      }
      await save(next.map(slimOutboxItem));
    });
    gate = write.catch(() => {}); return write;
  };
  async function restore(row) {
    if (isData(row.photo) || isData(row.sticker)) { await media.put(row.id, { photo: row.photo || null, sticker: row.sticker || null }); return { ...row, photo: row.photo || null, sticker: row.sticker || null }; }
    const blob = (await media.get(row.id)) || {};
    return { ...row, photo: blob.photo || null, sticker: blob.sticker || null };
  }
  /**
   * Oldest-first among messages that are still sendable. A failed or rejected row stays in the queue
   * ("Not sent · Tap to retry") and later messages are still drained, so a hung or failed earlier
   * send cannot leave later text stuck on Sending… forever. Successful sends keep their relative order.
   */
  async function drain() {
    if (busy) return; busy = true;
    try {
      for (;;) {
        const item = items.find((row) => !row.rejected && !row.failed);
        if (!item) break;
        try { await withTimeout(send(item), timeoutMs, sendTimeout()); await media.remove(item.id); await persist(items.filter((row) => row.id !== item.id)); } catch (error) {
          const rejected = isPermanentSendError(error);
          setItems(items.map((row) => (row.id === item.id ? { ...row, failed: true, rejected } : row)));
        }
      }
    } finally { busy = false; }
  }
  async function enqueue(item) { const prev = items; try { await persist([...prev, item]); } catch (error) { setItems(prev); throw error; } drain(); return item; }
  return {
    snapshot: () => items, persist, enqueue, drain,
    // Tapping retry re-attempts that message now, plus any transiently failed message ahead of it (order is kept).
    retry(id) { persist(items.map((row) => (row.id === id ? { ...row, failed: false, rejected: false } : row.failed && !row.rejected ? { ...row, failed: false } : row))).catch(() => {}); drain(); },
    resume() { setItems(items.map((row) => (row.failed ? { ...row, failed: false, rejected: false } : row))); drain(); },
    async hydrate() {
      // A row whose side-stored media is gone has nothing left to send (and renders as nothing): drop it rather than retry it forever.
      const disk = []; for (const row of (await load()) || []) { const full = await restore(row); if (hasContent(full)) disk.push(full); }
      await persist(mergeOutbox(disk, items)); drain();
    },
  };
}