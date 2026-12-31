import { isAuthFailure } from './authFailure.js';
import { normalizeCode } from './people.js';
import { SEND_TIMEOUT_MS, withTimeout } from './timeout.js';
/** queued → sending → acked|failed. Media side-stored by id. */
export function mergeOutbox(disk, memory) {
  const map = new Map();
  for (const item of disk || []) if (item?.id) map.set(item.id, item);
  for (const item of memory || []) if (item?.id) map.set(item.id, item);
  return [...map.values()];
}
export const slimOutboxItem = ({ photo, sticker, hasPhoto, hasSticker, file, ...rest }) => ({
  ...rest,
  photo: null,
  sticker: null,
  ...(file ? { file: { uri: file.uri, name: file.name, mime: file.mime, ...(file.size ? { size: file.size } : {}), ...(file.duration ? { duration: file.duration } : {}), ...(file.kind ? { kind: file.kind } : {}), ...(file.file ? { file: file.file } : {}) } } : {}),
});
const outboxOk = (item) => item && typeof item.id === 'string' && typeof item.contactId === 'string' && typeof item.createdAt === 'number' && typeof item.body === 'string';
/** Disk envelope `{ ownerId, items }` — other accounts on the device must not drain it. */
export function parseOutbox(raw, ownerId) {
  const id = normalizeCode(ownerId);
  if (!id || raw == null || raw === '') return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return [];
    if (!parsed || parsed.ownerId !== id || !Array.isArray(parsed.items)) return [];
    return parsed.items.filter(outboxOk);
  } catch { return []; }
}
export function serializeOutbox(items, ownerId) {
  const id = normalizeCode(ownerId);
  if (!id || !items?.length) return null;
  return JSON.stringify({ ownerId: id, items });
}
const PERMANENT = new Set(['message_invalid', 'person_not_found', 'INVALID_ARGUMENT', 'permission-denied', 'not-found', 'failed-precondition', 'invalid-argument']);
const SIZE_RE = /longer than 1048487|exceeds the maximum size allowed|invalid document/i;
export const isPermanentSendError = (error) => !isAuthFailure(error) && (PERMANENT.has(error?.code) || SIZE_RE.test(String(error?.message || '')));
/** Visible "Not sent" window before an automatic retry; grows with attempts. */
const SEND_BACKOFF_MS = [15_000, 30_000, 60_000, 120_000];
export const sendBackoffMs = (attempts = 0) => SEND_BACKOFF_MS[Math.min(Math.max(0, attempts | 0), SEND_BACKOFF_MS.length - 1)];
const sendTimeout = () => { const e = new Error('send_timeout'); e.code = 'send_timeout'; return e; };
const hasContent = (row) => Boolean(row && ((typeof row.body === 'string' && row.body.trim()) || row.photo || row.sticker || row.file));
const isData = (v) => typeof v === 'string' && v.startsWith('data:image/');
const isFresh = (row) => row && row.status === 'queued' && !row.failed && !row.rejected;
const canSend = (row, t) => row && !row.rejected && row.status !== 'sending' && !((row.status === 'failed' || row.failed) && (row.nextAt || 0) > t);
const pickSendable = (rows, t) => rows.find((row) => canSend(row, t) && isFresh(row)) || rows.find((row) => canSend(row, t));
export function createOutbox({ load, save, send, media, onChange = () => {}, onQueued = () => {}, timeoutMs = SEND_TIMEOUT_MS, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout }) {
  let items = [], gate = Promise.resolve(), busy = false, timer = null;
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
  const armRetry = () => {
    if (timer != null) { clearTimer(timer); timer = null; }
    const t = now();
    let wait = Infinity;
    for (const row of items) {
      if (!row || row.rejected || !(row.failed || row.status === 'failed')) continue;
      const due = (row.nextAt || 0) - t;
      if (due > 0 && due < wait) wait = due;
    }
    if (!Number.isFinite(wait) || wait === Infinity || wait > 24 * 60 * 60 * 1000) return;
    timer = setTimer(() => { timer = null; drain(); }, wait);
    timer?.unref?.();
  };
  async function restore(row) {
    if (isData(row.photo) || isData(row.sticker)) { await media.put(row.id, { photo: row.photo || null, sticker: row.sticker || null }); return { ...row, photo: row.photo || null, sticker: row.sticker || null }; }
    const blob = (await media.get(row.id)) || {};
    return { ...row, photo: blob.photo || null, sticker: blob.sticker || null };
  }
  async function drain() {
    if (busy) return; busy = true;
    try {
      // Auth/session abort used to leave status:'sending' with busy=false → sticky "Sending…".
      if (items.some((row) => row.status === 'sending')) {
        setItems(items.map((row) => (row.status === 'sending' ? { ...row, status: 'failed', failed: true, nextAt: Math.max(row.nextAt || 0, now() + sendBackoffMs(row.attempts || 0)) } : row)));
      }
      for (;;) {
        const t = now(), item = pickSendable(items, t);
        if (!item) break;
        setItems(items.map((row) => (row.id === item.id ? { ...row, status: 'sending', failed: false } : row)));
        try {
          await withTimeout(send(item), timeoutMs, sendTimeout());
          await media.remove(item.id); await persist(items.filter((row) => row.id !== item.id));
        } catch (error) {
          if (isAuthFailure(error)) {
            await persist(items.map((row) => (row.id === item.id ? { ...row, status: 'queued', failed: false, rejected: false, nextAt: 0, attempts: row.attempts || 0 } : row)));
            break;
          }
          const rejected = isPermanentSendError(error);
          const attempts = (item.attempts || 0) + 1;
          await persist(items.map((row) => (row.id === item.id ? {
            ...row,
            status: 'failed',
            failed: true,
            rejected,
            attempts,
            nextAt: rejected ? Number.MAX_SAFE_INTEGER : t + sendBackoffMs(attempts - 1),
          } : row)));
        }
      }
    } finally { busy = false; armRetry(); }
  }
  async function enqueue(item) {
    const prev = items, row = { ...item, status: 'queued', failed: false, rejected: false, nextAt: 0, attempts: 0 };
    try { await persist([...prev, row]); } catch (error) { setItems(prev); throw error; }
    onQueued(row);
    drain(); return row;
  }
  return {
    snapshot: () => items, persist, enqueue, drain,
    retry(id) { persist(items.map((row) => (row.id === id ? { ...row, status: 'queued', failed: false, rejected: false, nextAt: 0 } : row))).catch(() => {}); drain(); },
    async hydrate() {
      const t = now(), disk = [];
      for (const row of (await load()) || []) {
        const full = await restore(row); if (!hasContent(full)) continue;
        const failed = !!(full.status === 'failed' || full.failed);
        const nextAt = failed ? Math.max(full.nextAt || 0, t + sendBackoffMs(full.attempts || 0)) : (full.nextAt || 0);
        disk.push({ ...full, restored: true, status: failed ? 'failed' : 'queued', failed, rejected: !!full.rejected, attempts: full.attempts || 0, nextAt });
      }
      await persist(mergeOutbox(disk, items)); drain();
    },
  };
}
