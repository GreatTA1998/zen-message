import { handleNotifySettle } from '$lib/notify.js';
import { apiLog, requestId } from '$lib/apiLog.js';

export const config = { maxDuration: 30 };

export const POST = async ({ request }) => {
  const rid = requestId();
  const t0 = Date.now();
  try {
    const res = await handleNotifySettle(request);
    apiLog({ route: '/api/notify/settle', status: res.status, ms: Date.now() - t0, requestId: rid });
    return res;
  } catch (error) {
    apiLog({ route: '/api/notify/settle', status: 500, code: 'notify_settle_failed', ms: Date.now() - t0, requestId: rid });
    throw error;
  }
};
