import { handleDigestCron } from '$lib/digestCron.js';
import { apiLog, requestId } from '$lib/apiLog.js';

export const config = { maxDuration: 30 };

export const GET = async ({ request }) => {
  const rid = requestId();
  const t0 = Date.now();
  try {
    const res = await handleDigestCron(request);
    apiLog({ route: '/api/cron/digest', status: res.status, ms: Date.now() - t0, requestId: rid });
    return res;
  } catch (error) {
    apiLog({ route: '/api/cron/digest', status: 500, code: 'digest_cron_failed', ms: Date.now() - t0, requestId: rid });
    throw error;
  }
};
