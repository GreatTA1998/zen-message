import { CODES, PROFILE, USER, isUid, normalizeId } from '../../expo/src/data/schema.js';
import { FEEDBACK_CODE } from '../../expo/src/bugReport.js';
import { adminDb } from './admin.js';

const fail = (code, status) => Object.assign(new Error(code), { code, status });

/** Connect `uid` to Elton (ID 55) both ways. Idempotent: active edges are left alone, other fields survive via merge; blocks are respected. */
export async function connectFounder(uid, db = adminDb()) {
  if (!isUid(uid)) throw fail('sign_in_required', 401);
  const code = normalizeId(FEEDBACK_CODE);
  const alias = (await db.doc(`${PROFILE}/${code}`).get()).exists ? code : normalizeId((await db.doc(`${CODES}/${code}`).get()).data()?.uid);
  if (!alias || !(await db.doc(`${PROFILE}/${alias}`).get()).exists) throw fail('feedback_unresolved', 404);
  if (alias === uid) return alias;
  const refs = [db.doc(`${USER}/${uid}/contacts/${alias}`), db.doc(`${USER}/${alias}/contacts/${uid}`)];
  const edges = await Promise.all(refs.map((ref) => ref.get()));
  if (edges.some((e) => e.data()?.status === 'blocked')) throw fail('blocked', 403);
  const batch = db.batch();
  refs.forEach((ref, i) => { if (edges[i].data()?.status !== 'active') batch.set(ref, { status: 'active' }, { merge: true }); });
  await batch.commit();
  return alias;
}
