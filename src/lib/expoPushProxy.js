const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const KINDS = new Set(['realtime', 'digest', 'timely']);
const TOKEN_RE = /^ExponentPushToken\[[A-Za-z0-9_-]{8,160}\]$/;

function sanitizePushMessage(item) {
  if (!item || typeof item !== 'object') return null;
  if (typeof item.to !== 'string' || !TOKEN_RE.test(item.to)) return null;
  if (typeof item.title !== 'string' || typeof item.body !== 'string') return null;
  const title = item.title.trim();
  const body = item.body.trim();
  if (!title || !body || title.length > 240 || body.length > 240) return null;
  const data = item.data;
  if (!data || typeof data !== 'object' || !KINDS.has(data.kind)) return null;
  const messageIds = Array.isArray(data.messageIds)
    ? data.messageIds.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 80).slice(0, 40)
    : [];
  const collapseId = typeof item.collapseId === 'string' ? item.collapseId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) : '';
  const message = {
    to: item.to,
    title,
    body,
    sound: item.sound === 'zen_chirp.wav' ? 'zen_chirp.wav' : item.sound === 'default' ? 'default' : null,
    priority: item.priority === 'high' ? 'high' : 'default',
    interruptionLevel: item.interruptionLevel === 'passive' ? 'passive' : 'active',
    channelId: ['zen-quiet', 'zen-chirp'].includes(item.channelId) ? item.channelId : 'zen-normal',
    ...(collapseId ? { collapseId } : {}),
    data: { kind: data.kind, quiet: data.quiet === true, messageIds },
  };
  // Privacy guard: the recipient's Focus mode must never leak through the push metadata. Only check the
  // fields WE build — title/body are the sender's own words, and rejecting e.g. "relax, it's fine" used to
  // 400 the whole batch and silently drop the notification.
  const meta = JSON.stringify({ ...message, title: '', body: '' });
  return meta.includes('relax') || meta.includes('batched') ? null : message;
}

export function sanitizePushMessages(body) {
  if (!Array.isArray(body) || body.length === 0 || body.length > 20) return null;
  const messages = [];
  for (const item of body) {
    const message = sanitizePushMessage(item);
    if (!message) return null;
    messages.push(message);
  }
  return messages;
}

const json = (body, status) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function forwardExpoPush(request, fetchImpl = fetch) {
  let payload = null;
  try {
    payload = await request.json();
  } catch {
    payload = null;
  }
  const messages = sanitizePushMessages(payload);
  if (!messages) return json({ error: 'invalid' }, 400);
  const upstream = await fetchImpl(EXPO_PUSH_URL, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(messages),
  });
  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: { 'content-type': upstream.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' },
  });
}