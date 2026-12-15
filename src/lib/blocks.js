/** Block / unblock a person. The blocker's own edge to them becomes 'blocked' (written by the host, so no rules deploy is needed):
 *  the message rules already require both edges 'active', the request rules cannot touch a blocked edge, and routing drops a blocked sender. */
import { MESSAGE, USER, edgePath, isGroupId, isUid, normalizeId } from '../../expo/src/data/schema.js';
import { adminAuth, adminDb } from './admin.js';
import { NOTIFY, forgetMessages } from './notify.js';

const fail = (code, status = 400) => Object.assign(new Error(code), { code, status });
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
/** What their side says about me, seen from my side once I unblock: nothing left to restore → the edge goes. */
const RESTORED = { active: 'active', 'pending-out': 'pending-in', 'pending-in': 'pending-out' };

export async function setBlocked({ db, callerUid, peer, blocked = true, now = Date.now() } = {}) {
  const me = normalizeId(callerUid), them = normalizeId(peer);
  if (!isUid(me)) throw fail('unauthorized', 401);
  if (!isUid(them) || them === me || isGroupId(them)) throw fail('person_not_found', 404);
  return db.runTransaction(async (tx) => {
    const mineRef = db.doc(edgePath(me, them)), notifyRef = db.doc(`${NOTIFY}/${me}`);
    const [mine, theirs, notify, user] = await Promise.all([tx.get(mineRef), tx.get(db.doc(edgePath(them, me))), tx.get(notifyRef), tx.get(db.doc(`${USER}/${me}`))]);
    if (!blocked) {
      if (mine.data()?.status !== 'blocked') return { blocked: false };
      const back = RESTORED[theirs.data()?.status];
      if (back) tx.set(mineRef, { status: back }, { merge: true }); else tx.delete(mineRef);
      return { blocked: false, status: back || null };
    }
    // Their queued messages (pending notifications, summary, owed pushes) go with the block.
    const nd = notify.exists ? notify.data() : null, held = new Set([...(nd?.notify || []).map((i) => i?.messageId), ...(nd?.digest?.messageIds || [])].filter(Boolean).map(String));
    const theirsHeld = [];
    for (const id of held) { const m = await tx.get(db.doc(`${MESSAGE}/${id}`)); if (m.exists && normalizeId(m.data().from) === them) theirsHeld.push(id); }
    tx.set(mineRef, { status: 'blocked' }, { merge: true });
    if (theirsHeld.length) tx.set(notifyRef, forgetMessages(me, nd, new Set(theirsHeld), user.exists ? user.data() : null, now), { merge: true });
    return { blocked: true, dropped: theirsHeld.length };
  });
}

/** POST /api/block { peer, blocked } — Bearer = the blocker. blocked:false unblocks. */
export async function handleBlock(request, { db, auth } = {}) {
  try {
    const m = /^Bearer\s+(\S+)/i.exec(request.headers.get('authorization') || '');
    const uid = m ? await (auth || adminAuth()).verifyIdToken(m[1]).then((t) => t.uid, () => null) : null;
    if (!uid) return json({ error: 'unauthorized' }, 401);
    const body = await request.json().catch(() => ({}));
    return json({ ok: true, ...await setBlocked({ db: db || adminDb(), callerUid: uid, peer: body?.peer, blocked: body?.blocked !== false }) }, 200);
  } catch (e) {
    if (!e.status) console.error('[block]', e?.code || e?.message || e);
    return json({ error: e.code || String(e.message || e) }, e.status || 500);
  }
}
