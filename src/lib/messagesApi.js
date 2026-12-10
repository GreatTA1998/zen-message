import { createCloudApi } from '../../expo/src/cloudApi.js';
import { EXPO_PUSH_URL } from '../../expo/src/expoPush.js';

/**
 * Hosted send: one createCloudApi writer on Vercel so phones do not OCC-write zenExpoState/live.
 * Session token in Authorization Bearer (or body.token). Idempotent on clientId / clientMessageId.
 */
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const statusFor = (code) => (code === 'sign_in_required' ? 401 : code === 'person_not_found' || code === 'message_invalid' ? 400 : 500);

let chain = Promise.resolve();
let api = null;
const cloud = () => (api ??= createCloudApi('live', { pushEndpoint: EXPO_PUSH_URL }));

export async function handleMessagesPost(request, { run } = {}) {
  let body = null;
  try { body = await request.json(); } catch { body = null; }
  if (!body || typeof body !== 'object') return json({ error: 'invalid' }, 400);
  const header = request.headers.get('authorization') || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const token = bearer || (typeof body.token === 'string' ? body.token : '');
  if (!token) return json({ error: 'sign_in_required' }, 401);
  const clientId = typeof body.clientId === 'string' && body.clientId
    ? body.clientId
    : (typeof body.clientMessageId === 'string' ? body.clientMessageId : '');
  const payload = {
    clientId,
    contactId: body.contactId,
    body: body.body,
    photo: body.photo,
    sticker: body.sticker,
    intent: body.intent,
    releaseAt: body.releaseAt,
    offsetMinutes: body.offsetMinutes,
  };
  const send = run || ((tok, b) => cloud()('/v1/messages', { token: tok, method: 'POST', body: b }));
  const work = async () => {
    try {
      const inbox = await send(token, payload);
      return json(inbox, 200);
    } catch (error) {
      const code = String(error?.code || error?.message || 'request_failed');
      return json({ error: code }, statusFor(code));
    }
  };
  const next = chain.then(work, work);
  chain = next.then(() => {}, () => {});
  return next;
}
