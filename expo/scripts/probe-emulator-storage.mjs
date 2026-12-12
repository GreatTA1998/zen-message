// Owner image upload against the Storage emulator. Prints status and body. Never prints the token.
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const stHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199';
const project = process.env.GCLOUD_PROJECT || 'project-z-e00fd';
const fail = (msg) => { console.error(`probe-emulator-storage FAIL: ${msg}`); process.exit(1); };
const signed = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }),
});
const user = await signed.json().catch(() => ({}));
if (!signed.ok || !user.localId || !user.idToken) fail(`auth emulator sign-up ${signed.status}`);
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/aAAgBAQABPxA=', 'base64');
const path = `media/${user.localId}/gate-probe-p.jpg`;
const url = `http://${stHost}/v0/b/${project}.appspot.com/o?name=${encodeURIComponent(path)}`;
const res = await fetch(url, { method: 'POST', headers: { Authorization: `Firebase ${user.idToken}`, 'Content-Type': 'image/jpeg' }, body: jpeg });
const body = (await res.text()).slice(0, 240).replace(/\s+/g, ' ');
if (!res.ok) fail(`${res.status} ${body}`);
console.log(`probe-emulator-storage PASS ${res.status} ${path}`);
