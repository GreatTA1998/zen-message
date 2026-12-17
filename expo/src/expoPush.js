import { withTimeout } from './timeout.js';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Hung Expo fetch must not wedge the single-flight api() chain (inbox → lookup/ADD). */
export const PUSH_TIMEOUT_MS = 8_000;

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
    ...(plan.data?.kind === 'digest' ? { threadId: 'zen-summary' } : {}),
    data: plan.data,
  };
}

/** Classify one Expo push ticket. 'ok' = accepted by Expo; 'unregistered' = token is dead; else 'retry'. */
export function ticketStatus(ticket) {
  if (ticket?.status === 'ok') return 'ok';
  if (ticket?.details?.error === 'DeviceNotRegistered') return 'unregistered';
  return 'retry';
}

/** Send to Expo → { ok, sent, results: [{ index, status: 'ok' | 'unregistered' | 'retry', error }] }.
 *  Never throws: a network / HTTP failure marks every message 'retry' so the outbox keeps it. */
export async function sendExpoPushes(messages, fetchImpl = fetch, endpoint = expoPushEndpoint(), timeoutMs = PUSH_TIMEOUT_MS) {
  if (!messages.length) return { ok: true, sent: 0, results: [] };
  const allRetry = (error) => ({ ok: false, sent: 0, results: messages.map((_, index) => ({ index, status: 'retry', error })) });
  let response, payload;
  try {
    response = await withTimeout(
      fetchImpl(endpoint, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(messages) }),
      timeoutMs,
      new Error('push_timeout'),
    );
    payload = await response.json().catch(() => null);
  } catch (error) {
    return allRetry(String(error?.message || error));
  }
  const tickets = Array.isArray(payload?.data) ? payload.data : null;
  if (!response.ok || !tickets) return allRetry(`http_${response.status}`);
  const results = messages.map((_, index) => {
    const ticket = tickets[index], status = ticketStatus(ticket);
    return { index, status, error: status === 'ok' ? null : ticket?.details?.error || ticket?.message || 'no_ticket' };
  });
  return { ok: results.every((r) => r.status === 'ok'), sent: results.filter((r) => r.status === 'ok').length, results };
}
