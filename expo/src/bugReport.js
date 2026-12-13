import { normalizeCode } from './people.js';

/** Elton's shareable ID: in-app bug reports land in his DM thread. */
export const FEEDBACK_CODE = '55';

/** Same shape and line breaks, zero characters leaked. */
export const maskText = (s) => String(s || '').replace(/\S/g, '•');

/** Screenshot to send: only once attached; the drawing, else masked unless the tester chose to show text. */
export const reportShot = ({ raw, masked, plain, attached, drawn } = {}) => (attached ? drawn || (plain ? raw : masked) || null : null);

/** Tester's note, then the silent diagnostics block (one "key: value" per line, blanks dropped). */
export const reportBody = (note, diag) => [String(note || '').trim(), '—', ...Object.entries(diag).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join('\n');

/** Resolve Elton, auto-connect via the host if needed (friend request as fallback), send through the outbox; returns the snackbar line. */
export async function deliverReport({ body, shot, me, contacts, resolve, connect, add, copy, photo, enqueue }) {
  const elton = normalizeCode(await resolve(FEEDBACK_CODE));
  if (!elton) throw new Error('feedback_unresolved');
  if (elton === normalizeCode(me)) { await copy(body); return 'You are Elton — report copied'; }
  const edge = contacts.find((c) => normalizeCode(c.id) === elton);
  if (edge?.status !== 'active') {
    try { await connect(); } catch (error) { console.debug(error); await add(FEEDBACK_CODE); return 'Asked Elton to connect — send again once he accepts'; }
  }
  await enqueue({ id: `local-${Date.now()}-report`, contactId: edge?.id || elton, contactName: edge?.firstName || 'Elton', body, photo: shot ? await photo(shot) : null, sticker: null, intent: 'anytime', createdAt: Date.now(), visible: true, releaseAt: null, direction: 'out' });
  return 'Thanks — sent to Elton';
}
