import { adminAuth } from '$lib/admin.js';
import { connectFounder } from '$lib/feedbackConnect.js';

const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** POST with Authorization: Bearer <Firebase ID token> → auto-accepts the caller's connection to Elton (in-app bug reports). */
export async function POST({ request }) {
  const header = request.headers.get('authorization') || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!idToken) return json({ code: 'sign_in_required' }, 401);
  try {
    const { uid } = await adminAuth().verifyIdToken(idToken);
    return json({ ok: true, uid: await connectFounder(uid) }, 200);
  } catch (error) {
    if (error?.code === 'auth/id-token-expired' || error?.code === 'auth/argument-error') return json({ code: 'sign_in_required' }, 401);
    if (error?.status) return json({ code: error.code }, error.status);
    console.error('[feedback/connect]', error?.code || error?.message || error);
    return json({ code: 'connect_failed' }, 500);
  }
}
