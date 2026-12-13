import { normalizeCode } from './people.js';

/** Elton's shareable ID: in-app bug reports land in his DM thread. */
export const FEEDBACK_CODE = '55';

/** Tester's note, then the silent diagnostics block (one "key: value" per line, blanks dropped). */
export const reportBody = (note, diag) => [String(note || '').trim(), '—', ...Object.entries(diag).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join('\n');

/** Resolve Elton, connect if needed (add-friend API), send through the outbox; returns the snackbar line. */
export async function deliverReport({ body, shot, me, contacts, resolve, add, copy, photo, enqueue }) {
  const elton = normalizeCode(await resolve(FEEDBACK_CODE));
  if (!elton) throw new Error('feedback_unresolved');
  if (elton === normalizeCode(me)) { await copy(body); return 'You are Elton — report copied'; }
  const edge = contacts.find((c) => normalizeCode(c.id) === elton);
  if (edge?.status !== 'active') {
    await add(FEEDBACK_CODE);
    if (edge?.status !== 'pending-in') return 'Asked Elton to connect — send again once he accepts';
  }
  await enqueue({ id: `local-${Date.now()}-report`, contactId: edge?.id || elton, contactName: edge?.firstName || 'Elton', body, photo: shot ? await photo(shot) : null, sticker: null, intent: 'anytime', createdAt: Date.now(), visible: true, releaseAt: null, direction: 'out' });
  return 'Thanks — sent to Elton';
}
