import { handleNotifyCron } from '$lib/notify.js';
import { apiLog, requestId } from '$lib/apiLog.js';

export const config = { maxDuration: 30 };

export const GET = async ({ request }) => {
  const rid = requestId();
  const t0 = Date.now();
  try {
    const res = await handleNotifyCron(request);
    apiLog({ route: '/api/cron/notify', status: res.status, ms: Date.now() - t0, requestId: rid });
    return res;
  } catch (error) {
    apiLog({ route: '/api/cron/notify', status: 500, code: 'notify_cron_failed', ms: Date.now() - t0, requestId: rid });
    throw error;
  }
};
