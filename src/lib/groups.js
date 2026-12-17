/** Group chats: create a group or add members. A group is a contact (id G + digits) with a zenProfiles card and one
 *  edge per member; the host writes all of it in one transaction. Anyone in a group may add people from their own contacts. */
import { MESSAGE, GROUP, PROFILE, USER, edgePath, isGroupId, isUid, normalizeId, profileDoc } from '../../expo/src/data/schema.js';
import { adminAuth, adminDb } from './admin.js';

export const GROUP_CAP = 12, GROUP_START = 1000, COUNTER = 'zenMeta/groups';
const fail = (code, status = 400) => Object.assign(new Error(code), { code, status });
const json = (body, status) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Leave a group: off its member list, and its edge goes from your strip. */
export async function leaveGroup({ db, callerUid, groupId } = {}) {
  const me = normalizeId(callerUid), gid = normalizeId(groupId);
  if (!isUid(me)) throw fail('unauthorized', 401);
  if (!isGroupId(gid)) throw fail('group_not_found', 404);
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`${GROUP}/${gid}`), group = await tx.get(ref);
    if (!group.exists || !(group.data().members || []).includes(me)) throw fail('group_not_found', 404);
    tx.set(ref, { members: group.data().members.filter((m) => m !== me) }, { merge: true });
    tx.delete(db.doc(edgePath(me, gid)));
    return { groupId: gid, left: true };
  });
}

export async function saveGroup({ db, callerUid, groupId, name, add = [], now = Date.now() } = {}) {
  const me = normalizeId(callerUid), gid = groupId ? normalizeId(groupId) : null;
  const adds = [...new Set((Array.isArray(add) ? add : []).map(normalizeId))].filter((id) => id !== me);
  if (!isUid(me)) throw fail('unauthorized', 401);
  if (!adds.length || adds.some((id) => !isUid(id))) throw fail('members_required');
  if (gid && !isGroupId(gid)) throw fail('group_not_found', 404);
  const title = String(name || '').trim().slice(0, 18);
  if (!gid && !title) throw fail('name_required');
  return db.runTransaction(async (tx) => {
    const counter = gid ? null : await tx.get(db.doc(COUNTER));
    const id = gid || 'G' + (counter.exists ? counter.data().next : GROUP_START);
    const groupRef = db.doc(`${GROUP}/${id}`), group = gid ? await tx.get(groupRef) : null;
    if (gid && (!group.exists || !(group.data().members || []).includes(me))) throw fail('group_not_found', 404);
    const had = gid ? group.data().members : [me];
    for (const p of adds) if ((await tx.get(db.doc(edgePath(me, p)))).data()?.status !== 'active' || (await tx.get(db.doc(edgePath(p, me)))).data()?.status === 'blocked') throw fail('not_a_contact');
    const members = [...new Set([...had, ...adds])];
    if (members.length > GROUP_CAP) throw fail('group_full');
    const fresh = members.filter((m) => !gid || !had.includes(m));
    const edges = await Promise.all(fresh.map((m) => tx.get(db.doc(edgePath(m, id)))));
    if (!gid) {
      tx.set(db.doc(COUNTER), { next: Number(id.slice(1)) + 1 });
      tx.set(db.doc(`${PROFILE}/${id}`), profileDoc({ firstName: title }));
    }
    tx.set(groupRef, gid ? { members } : { members, createdAt: now }, { merge: true });
    fresh.forEach((m, i) => { if (!edges[i].exists) tx.set(db.doc(edgePath(m, id)), { status: 'active' }); });
    return { groupId: id, members, sync: Boolean(gid) };
  }).then(async ({ sync, ...result }) => {
    // Older app builds list a group by the member snapshot on each message; bring every message up to the current member list so they see the history.
    if (sync) {
      const snap = await db.collection(MESSAGE).where('to', '==', result.groupId).get();
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = db.batch();
        for (const d of snap.docs.slice(i, i + 400)) batch.update(d.ref, { members: [...new Set([...(d.data().members || []), ...result.members])] });
        await batch.commit();
      }
    }
    return result;
  });
}

/** POST /api/groups { name, add } creates; { groupId, add } adds members. Bearer = a member. */
export async function handleGroups(request, { db, auth } = {}) {
  try {
    const m = /^Bearer\s+(\S+)/i.exec(request.headers.get('authorization') || '');
    const uid = m ? await (auth || adminAuth()).verifyIdToken(m[1]).then((t) => t.uid, () => null) : null;
    if (!uid) return json({ error: 'unauthorized' }, 401);
    const body = await request.json().catch(() => ({}));
    const db_ = db || adminDb();
    return json({ ok: true, ...await (body?.leave === true ? leaveGroup({ db: db_, callerUid: uid, groupId: body?.groupId }) : saveGroup({ db: db_, callerUid: uid, groupId: body?.groupId, name: body?.name, add: body?.add })) }, 200);
  } catch (e) {
    if (!e.status) console.error('[groups]', e?.code || e?.message || e);
    return json({ error: e.code || String(e.message || e) }, e.status || 500);
  }
}
