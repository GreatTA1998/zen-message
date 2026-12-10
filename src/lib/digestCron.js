import { createCloudApi } from '../../expo/src/cloudApi.js';
import { EXPO_PUSH_URL } from '../../expo/src/expoPush.js';
import { cutoverExists } from './notify.js';
import { hostFirestore } from './serviceAccount.js';

/**
 * Vercel Cron adapter (every minute): one gated scheduler tick (expo/src/notifications/gate.js decides
 * whether the big state doc must be read at all). Safe to run late, twice, or concurrently.
 * After P5 writes zenMeta/cutover, this becomes a no-op; /api/cron/notify owns scheduling.
 */
export const authorized = (request, secret) => !secret || request.headers.get('authorization') === `Bearer ${secret}`;
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const firestore = hostFirestore();
const runDigestTick = () => createCloudApi('live', { pushEndpoint: EXPO_PUSH_URL, ...firestore }).gatedTick(Date.now());

export async function handleDigestCron(request, { secret = process.env.CRON_SECRET, run = runDigestTick, cutover = cutoverExists } = {}) {
  if (!authorized(request, secret)) return json({ error: 'unauthorized' }, 401);
  try {
    if (await cutover()) return json({ ok: true, skipped: true, cutover: true, released: 0, retried: 0, pushFailures: 0 }, 200);
    const result = await run();
    const summary = { released: result?.released?.length || 0, retried: result?.retried || 0, pushFailures: (result?.pushes || []).filter((p) => p.status !== 'ok').length };
    if (!result?.skipped) console.log(`[digest-cron] gate=${result?.reason || 'n/a'} released=${summary.released} retried=${summary.retried} pushFailures=${summary.pushFailures}`);
    return json({ ok: true, skipped: Boolean(result?.skipped), ...summary }, 200);
  } catch (error) {
    console.error('[digest-cron] failed', error);
    return json({ ok: false, error: String(error?.code || error?.message || error) }, 500);
  }
}
