import { randomUUID } from 'node:crypto';
import { CODES, GROUP, PROFILE, USER, MESSAGE, PUSH, REPORT, isGroupId, isUid, profileDoc, settingsDoc } from '../../expo/src/data/schema.js';
import { accountCodeCandidates } from './accountCodes.js';
import { adminAuth, adminDb } from './admin.js';
import { createAppleRevoker } from './appleRevoke.js';
import { createTokenVerifier } from './signInToken.js';

const IDENTS = 'zenIdentities';
const expected = (code) => Object.assign(new Error(code), { code, expected: true });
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

/** Identity → uid, create (auto-widen), mint custom token, delete. */
export function createAccounts({ db = adminDb(), auth = adminAuth(), verify = createTokenVerifier(), apple = createAppleRevoker() } = {}) {
  const profiles = db.collection(PROFILE);
  const users = db.collection(USER);
  const idents = db.collection(IDENTS);
  const keysFor = (provider, subject, email) => [`${provider}:${subject}`, ...(email ? [`email:${email}`] : [])];

  /**
   * Sign in with Apple accounts must revoke Apple's tokens before deletion (guideline 5.1.1(v)).
   * Missing code -> ask the client to re-authenticate with Apple (nothing is deleted yet); another Apple ID -> refuse.
   * Apple/network/config failures are logged but never trap someone in an account they asked to delete.
   */
  async function revokeApple(subjects, { appleCode, appleUnavailable }) {
    if (!subjects.length || !apple.configured) return;
    if (!appleCode) {
      if (appleUnavailable) return;
      throw expected('apple_reauth_required');
    }
    try {
      const { subject, refreshToken } = await apple.exchange(appleCode);
      if (!subjects.includes(subject)) throw expected('apple_account_mismatch');
      await apple.revoke(refreshToken);
    } catch (error) {
      if (error?.expected) throw error;
      if (error?.code === 'apple_invalid_grant') throw expected('apple_reauth_required');
      console.error('[account/delete] apple revoke', error?.code || error?.message || error, error?.apple || '');
    }
  }

  async function uidFor(keys) {
    for (const key of keys) {
      const snap = await idents.doc(key).get();
      if (snap.exists) return snap.data().uid;
    }
    return null;
  }

  /** Write missing identity keys; refuse if a key already points at another uid (R32/R33). */
  async function attachKeys(uid, keys, collide, link) {
    await db.runTransaction(async (tx) => {
      if (link) {
        const born = (await tx.get(db.doc(`zenMeta/born_${uid}`))).data()?.born;
        if (!(await tx.get(profiles.doc(uid))).exists || (born && born !== link.born)) throw expected('sign_in_required');
      }
      for (const key of keys) {
        const snap = await tx.get(idents.doc(key));
        if (snap.exists) {
          if (snap.data().uid !== uid) {
            throw expected(collide || (key.startsWith('email:') ? 'identity_collision' : 'provider_in_use'));
          }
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
      tx.set(db.doc(`zenMeta/born_${uid}`), { born: randomUUID() });
      tx.set(users.doc(uid), settingsDoc({}));
      for (const key of keys) tx.set(idents.doc(key), { uid });
      return uid;
    });
  }

  return {
    async mintToken({ idToken, firstName = '' } = {}) {
      const { provider, subject, email } = await verify(idToken);
      const keys = keysFor(provider, subject, email);
      const uid = (await uidFor(keys)) || (await createUid(provider, subject, email, firstName));
      await attachKeys(uid, keys, 'identity_collision');
      const born = (await db.doc(`zenMeta/born_${uid}`).get()).data()?.born;
      return { customToken: await auth.createCustomToken(uid, born ? { zenBorn: born } : undefined), uid };
    },

    async linkIdentity({ uid, idToken, zenBorn } = {}) {
      if (!isUid(uid)) throw expected('sign_in_required');
      const { provider, subject, email } = await verify(idToken);
      await attachKeys(uid, keysFor(provider, subject, email), undefined, { born: zenBorn });
      return { ok: true, provider };
    },

    async listProviders(uid) {
      if (!uid) return [];
      const snap = await idents.where('uid', '==', uid).get();
      return idpKeys(snap.docs.map((d) => d.id)).map((id) => id.slice(0, id.indexOf(':')));
    },

    async deleteAccount(uid, { appleCode = '', appleUnavailable = false } = {}) {
      if (!uid) throw expected('sign_in_required');
      const googleSubjects = [];
      const idSnap = await idents.where('uid', '==', uid).get();
      await revokeApple(idSnap.docs.filter((doc) => doc.id.startsWith('apple:')).map((doc) => doc.id.slice(6)), { appleCode, appleUnavailable });
      // Kept so people who had this account as a contact can see "<Name> deleted their account."
      const firstName = String((await profiles.doc(uid).get()).data()?.firstName || '').trim();
      const batch = db.batch();
      // Mark peers first: the contact list and the name are only readable while this account still exists, and a
      // failure here leaves the account intact so a retry can finish. Deleting first stranded peers with active edges.
      const contacts = await users.doc(uid).collection('contacts').listDocuments();
      for (let i = 0; i < contacts.length; i += 400) {
        const part = contacts.slice(i, i + 400);
        // Each remaining contact keeps their edge, marked 'deleted', until they tap Remove chat. Someone who blocked
        // this account keeps it hidden (blocked); group edges (G…) have no reciprocal.
        const theirs = await Promise.all(part.map((ref) => (isGroupId(ref.id) ? null : users.doc(ref.id).collection('contacts').doc(uid).get())));
        const b = db.batch();
        part.forEach((ref, j) => {
          const t = theirs[j];
          if (t?.exists && t.data()?.status !== 'blocked') b.set(t.ref, { status: 'deleted', ...(firstName ? { firstName } : {}) });
        });
        await b.commit();
      }

      batch.delete(profiles.doc(uid));
      batch.delete(users.doc(uid));
      batch.delete(db.doc(`zenNotify/${uid}`));
      batch.delete(db.doc(`zenMeta/born_${uid}`));
      await batch.commit();
      // Identities go after the profile so a link that raced the first read cannot map a recycled uid.
      const sweep = db.batch();
      (await idents.where('uid', '==', uid).get()).docs.forEach((doc) => {
        if (doc.id.startsWith('google:')) googleSubjects.push(doc.id.slice(7));
        sweep.delete(doc.ref);
      });
      await sweep.commit();

      for (let i = 0; i < contacts.length; i += 400) {
        const b = db.batch();
        contacts.slice(i, i + 400).forEach((ref) => b.delete(ref));
        await b.commit();
      }
      await deleteQuery(db, db.collection(CODES).where('uid', '==', uid));
      // Leave every group; other people's group messages stay (only this account's own messages go).
      for (const g of (await db.collection(GROUP).where('members', 'array-contains', uid).get()).docs) await g.ref.update({ members: g.data().members.filter((m) => m !== uid) });
      const mine = (await db.collection(MESSAGE).where('members', 'array-contains', uid).get()).docs.filter((d) => !isGroupId(d.data().to) || d.data().from === uid);
      for (let i = 0; i < mine.length; i += 400) { const b = db.batch(); mine.slice(i, i + 400).forEach((d) => b.delete(d.ref)); await b.commit(); }
      await deleteQuery(db, db.collection(PUSH).where('uid', '==', uid));
      await deleteQuery(db, db.collection(REPORT).where('reporterId', '==', uid));
      await deleteQuery(db, db.collection(REPORT).where('reportedId', '==', uid));

      const dropAuth = async (id) => { try { await auth.deleteUser(id); } catch (e) { if (e?.code !== 'auth/user-not-found') throw e; } };
      await dropAuth(uid);
      for (const subject of googleSubjects) await dropAuth(subject);
    },
  };
}
