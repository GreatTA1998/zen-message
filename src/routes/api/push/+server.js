import { forwardExpoPush } from '$lib/expoPushProxy.js';
import { apiLog, requestId } from '$lib/apiLog.js';

export const POST = async ({ request }) => {
  const rid = requestId();
  const t0 = Date.now();
  try {
    const res = await forwardExpoPush(request);
    apiLog({ route: '/api/push', status: res.status, ms: Date.now() - t0, requestId: rid });
    return res;
  } catch (error) {
    apiLog({ route: '/api/push', status: 500, code: 'push_failed', ms: Date.now() - t0, requestId: rid });
    throw error;
  }
};
