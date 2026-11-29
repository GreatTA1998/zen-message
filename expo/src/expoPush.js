export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export function expoPushEndpoint() {
  const origin = typeof location !== 'undefined' ? location.origin : '';
  return typeof document !== 'undefined' && /^https?:\/\//.test(origin) ? `${origin}/api/push` : EXPO_PUSH_URL;
}

/** Digest pushes share the local wake notice's identifier ('zen-digest'): on iOS the APNs collapse id
 *  becomes the notification identifier, so a push + an already-armed local notice show as ONE banner.
 *  Immediate pushes collapse per message, so an at-least-once retry replaces instead of stacking. */
export function pushCollapseId(plan) {
  if (plan.data?.kind === 'digest') return 'zen-digest';
  return String(plan.data?.messageIds?.[0] || plan.data?.kind || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

export function pushMessage(token, plan) {
  const collapseId = pushCollapseId(plan);
  return {
    to: token,
    title: plan.title,
    body: plan.body,
    sound: plan.quiet ? null : 'default',
    priority: plan.quiet ? 'default' : 'high',
    interruptionLevel: plan.quiet ? 'passive' : 'active',
    channelId: plan.quiet ? 'zen-quiet' : 'zen-normal',
    ...(collapseId ? { collapseId } : {}),
    data: plan.data,
  };
}

export const pushesFor = (effects, token) =>
  token ? effects.filter((e) => e.type === 'present' && e.plan).map((e) => pushMessage(token, e.plan)) : [];

/** Classify one Expo push ticket. 'ok' = accepted by Expo; 'unregistered' = token is dead; else 'retry'. */
export function ticketStatus(ticket) {
  if (ticket?.status === 'ok') return 'ok';
  if (ticket?.details?.error === 'DeviceNotRegistered') return 'unregistered';
  return 'retry';
}

/**
 * Send to Expo and return one result per message: { index, status: 'ok' | 'unregistered' | 'retry', error }.
 * Never throws: a network / HTTP failure marks every message 'retry' so the outbox keeps it.
 */
export async function sendExpoPushes(messages, fetchImpl = fetch, endpoint = expoPushEndpoint()) {
  if (!messages.length) return { ok: true, sent: 0, results: [] };
  let payload = null, httpOk = false, httpStatus = 0;
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
    httpOk = response.ok; httpStatus = response.status;
    payload = await response.json().catch(() => null);
  } catch (error) {
    return { ok: false, sent: 0, results: messages.map((_, index) => ({ index, status: 'retry', error: String(error?.message || error) })) };
  }
  const tickets = Array.isArray(payload?.data) ? payload.data : null;
  if (!httpOk || !tickets) {
    return { ok: false, sent: 0, results: messages.map((_, index) => ({ index, status: 'retry', error: `http_${httpStatus}` })) };
  }
  const results = messages.map((_, index) => {
    const ticket = tickets[index];
    const status = ticketStatus(ticket);
    return { index, status, error: status === 'ok' ? null : ticket?.details?.error || ticket?.message || 'no_ticket' };
  });
  return { ok: results.every((r) => r.status === 'ok'), sent: results.filter((r) => r.status === 'ok').length, results };
}
