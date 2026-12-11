import { CODES, PROFILE, USER, MESSAGE, PUSH, REPORT, profileDoc, settingsDoc } from '../../expo/src/data/schema.js';
import { accountCodeCandidates, nextAccountCode } from './accountCodes.js';
import { adminAuth, adminDb } from './admin.js';
import { createTokenVerifier } from './signInToken.js';

export { accountCodeCandidates, nextAccountCode };

const IDENTS = 'zenIdentities';
const expected = (code) => Object.assign(new Error(code), { code, expected: true });
/** IdP aliases only — ignore `email:` and any non-provider keys (ops tombstones live in `zenMeta/`, not here). */
export const idpKeys = (ids) => ids.filter((id) => id.startsWith('apple:') || id.startsWith('google:'));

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

  /** Write missing identity keys; refuse if a key already points at another uid (R32/R33). */
  async function attachKeys(uid, keys) {
    await db.runTransaction(async (tx) => {
      for (const key of keys) {
        const snap = await tx.get(idents.doc(key));
        if (snap.exists) {
          if (snap.data().uid !== uid) throw expected(key.startsWith('email:') ? 'identity_collision' : 'provider_in_use');
        } else tx.set(idents.doc(key), { uid });
      }
    });
  }

  async function createUid(provider, subject, email, firstName) {
    const keys = keysFor(provider, subject, email);
    const codes = db.collection(CODES);
    return db.runTransaction(async (tx) => {
      for (const key of keys) {
        const snap = await tx.get(idents.doc(key));
        if (snap.exists) return snap.data().uid;
      }
      let uid = null;
      for (const code of accountCodeCandidates(provider, subject)) {
        if (!(await tx.get(profiles.doc(code))).exists && !(await tx.get(codes.doc(code))).exists) { uid = code; break; }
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
      await attachKeys(uid, keys);
      return { customToken: await auth.createCustomToken(uid), uid };
    },

    /** Attach a verified Apple/Google token to the signed-in Zen uid (R33). */
    async linkIdentity({ uid, idToken } = {}) {
      await requireCutover();
      if (!uid) throw expected('sign_in_required');
      const { provider, subject, email } = await verify(idToken);
      await attachKeys(uid, keysFor(provider, subject, email));
      return { ok: true, provider };
    },

    /** Linked IdPs for a Zen uid — `apple:` / `google:` only (never `email:` or ops meta). */
    async listProviders(uid) {
      if (!uid) return [];
      const snap = await idents.where('uid', '==', uid).get();
      return idpKeys(snap.docs.map((d) => d.id)).map((id) => id.slice(0, id.indexOf(':')));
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
      await deleteQuery(db, db.collection(CODES).where('uid', '==', uid));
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
