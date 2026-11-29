import { createCloudApi } from '../../expo/src/cloudApi.js';
import { EXPO_PUSH_URL } from '../../expo/src/expoPush.js';

/**
 * Server-side scheduler tick (Vercel Cron, every minute). Releases every Focus digest whose time has come
 * and re-sends any push still sitting in a user's outbox. Safe to run any number of times, concurrently,
 * or late: each digest flips to presented exactly once inside a Firestore precondition write, and outbox
 * ids are stable so a retry can only re-send the same notification (iOS collapses it by collapse id).
 */
export function authorized(request, secret) {
  if (!secret) return true; // the job only releases what is already due; a secret just limits who can poke it
  return request.headers.get('authorization') === `Bearer ${secret}`;
}

export async function runDigestTick({ api = createCloudApi('live', { pushEndpoint: EXPO_PUSH_URL }), now = Date.now() } = {}) {
  // Reads only the tiny gate doc + state-doc metadata unless something may be due.
  return api.gatedTick(now);
}

export async function handleDigestCron(request, { secret = process.env.CRON_SECRET, run = runDigestTick } = {}) {
  if (!authorized(request, secret)) return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { 'content-type': 'application/json' } });
  try {
    const result = await run();
    const failed = (result?.pushes || []).filter((p) => p.status !== 'ok');
    if (!result?.skipped) console.log(`[digest-cron] gate=${result?.reason || 'n/a'} released=${result?.released?.length || 0} retried=${result?.retried || 0} pushFailures=${failed.length}`);
    return new Response(JSON.stringify({ ok: true, skipped: Boolean(result?.skipped), released: result?.released?.length || 0, retried: result?.retried || 0, pushFailures: failed.length }), { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  } catch (error) {
    console.error('[digest-cron] failed', error);
    return new Response(JSON.stringify({ ok: false, error: String(error?.code || error?.message || error) }), { status: 500, headers: { 'content-type': 'application/json' } });
  }
}
