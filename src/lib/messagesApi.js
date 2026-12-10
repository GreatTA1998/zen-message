import { createCloudApi } from '../../expo/src/cloudApi.js';
import { EXPO_PUSH_URL } from '../../expo/src/expoPush.js';

/**
 * Hosted send: createCloudApi on Vercel so phones do not OCC-write zenExpoState/live.
 * Session token = hex(24) from deviceApi; reject other shapes before any Firestore read.
 * No isolate-wide mutex — garbage tokens must not queue ahead of real sends (OCC retries instead).
 */
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const statusFor = (code) => (code === 'sign_in_required' ? 401 : code === 'person_not_found' || code === 'message_invalid' ? 400 : 500);
export const isSessionToken = (token) => typeof token === 'string' && /^[a-f0-9]{48}$/i.test(token);

let api = null;
const cloud = () => (api ??= createCloudApi('live', { pushEndpoint: EXPO_PUSH_URL }));

export async function handleMessagesPost(request, { run } = {}) {
  let body = null;
  try { body = await request.json(); } catch { body = null; }
  if (!body || typeof body !== 'object') return json({ error: 'invalid' }, 400);
  const header = request.headers.get('authorization') || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const token = bearer || (typeof body.token === 'string' ? body.token : '');
  if (!isSessionToken(token)) return json({ error: 'sign_in_required' }, 401);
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
  try {
    return json(await send(token, payload), 200);
  } catch (error) {
    const code = String(error?.code || error?.message || 'request_failed');
    return json({ error: code }, statusFor(code));
  }
}
