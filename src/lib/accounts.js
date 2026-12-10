import { PROFILE, USER, MESSAGE, PUSH, REPORT, profileDoc, settingsDoc } from '../../expo/src/data/schema.js';
import { adminAuth, adminDb } from './admin.js';
import { createTokenVerifier } from './signInToken.js';

const IDENTS = 'zenIdentities';
const expected = (code) => Object.assign(new Error(code), { code, expected: true });

function fnv(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  return hash >>> 0;
}

/** Yield numeric Zen ID candidates: width 2, then 3, … Leading zeros matter. Legacy letter codes are never minted. */
export function* accountCodeCandidates(provider, subject, { minWidth = 2, maxWidth = 8 } = {}) {
  for (let width = minWidth; width <= maxWidth; width += 1) {
    const cap = 10 ** width;
    const start = fnv(`${provider}:${subject}`) % cap;
    for (let n = 0; n < cap; n += 1) yield String((start + n) % cap).padStart(width, '0');
  }
}

/** Next free numeric Zen ID at the smallest width that still has a slot. */
export function nextAccountCode(provider, subject, taken = () => false, opts) {
  for (const code of accountCodeCandidates(provider, subject, opts)) if (!taken(code)) return code;
  return null;
}

async function deleteQuery(db, query) {
  for (;;) {
    const snap = await query.limit(400).get();
    if (snap.empty) return;
    const batch = db.batch();
    snap.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    if (snap.size < 400) return;
  }
}

/** Identity → uid, create (auto-widen), mint custom token, delete. Guards on `zenMeta/cutover`. */
export function createAccounts({ db = adminDb(), auth = adminAuth(), verify = createTokenVerifier() } = {}) {
  const profiles = db.collection(PROFILE);
  const users = db.collection(USER);
  const idents = db.collection(IDENTS);
  const keysFor = (provider, subject, email) => [`${provider}:${subject}`, ...(email ? [`email:${email}`] : [])];

  async function requireCutover() {
    if (!(await db.doc('zenMeta/cutover').get()).exists) throw expected('not_migrated');
  }

  async function uidFor(keys) {
    for (const key of keys) {
      const snap = await idents.doc(key).get();
      if (snap.exists) return snap.data().uid;
    }
    return null;
  }

  async function createUid(provider, subject, email, firstName) {
    const keys = keysFor(provider, subject, email);
    return db.runTransaction(async (tx) => {
      for (const key of keys) {
        const snap = await tx.get(idents.doc(key));
        if (snap.exists) return snap.data().uid;
      }
      let uid = null;
      for (const code of accountCodeCandidates(provider, subject)) {
        if (!(await tx.get(profiles.doc(code))).exists) { uid = code; break; }
      }
      if (!uid) throw expected('code_exhausted');
      tx.set(profiles.doc(uid), profileDoc({ firstName }));
      tx.set(users.doc(uid), settingsDoc({}));
      for (const key of keys) tx.set(idents.doc(key), { uid });
      return uid;
    });
  }

  return {
    async mintToken({ idToken, firstName = '' } = {}) {
      await requireCutover();
      const { provider, subject, email } = await verify(idToken);
      const keys = keysFor(provider, subject, email);
      const uid = (await uidFor(keys)) || (await createUid(provider, subject, email, firstName));
      return { customToken: await auth.createCustomToken(uid), uid };
    },

    async deleteAccount(uid) {
      if (!uid) throw expected('sign_in_required');
      const googleSubjects = [];
      const idSnap = await idents.where('uid', '==', uid).get();
      const batch = db.batch();
      idSnap.docs.forEach((doc) => {
        if (doc.id.startsWith('google:')) googleSubjects.push(doc.id.slice(7));
        batch.delete(doc.ref);
      });
      batch.delete(profiles.doc(uid));
      batch.delete(users.doc(uid));
      batch.delete(db.doc(`zenNotify/${uid}`));
      await batch.commit();

      const contacts = await users.doc(uid).collection('contacts').listDocuments();
      for (let i = 0; i < contacts.length; i += 400) {
        const b = db.batch();
        contacts.slice(i, i + 400).forEach((ref) => b.delete(ref));
        await b.commit();
      }
      await deleteQuery(db, db.collection(MESSAGE).where('members', 'array-contains', uid));
      await deleteQuery(db, db.collection(PUSH).where('uid', '==', uid));
      await deleteQuery(db, db.collection(REPORT).where('reporterId', '==', uid));
      await deleteQuery(db, db.collection(REPORT).where('reportedId', '==', uid));

      const dropAuth = async (id) => { try { await auth.deleteUser(id); } catch (e) { if (e?.code !== 'auth/user-not-found') throw e; } };
      await dropAuth(uid);
      for (const subject of googleSubjects) await dropAuth(subject);
    },
  };
}
