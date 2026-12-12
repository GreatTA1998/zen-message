// After a sim photo send: the message and object must be on the emulators, resized.
// FIRESTORE_EMULATOR_HOST FIREBASE_STORAGE_EMULATOR_HOST PHOTO_ORIGINAL_BYTES
const fsHost = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const stHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199';
const project = process.env.GCLOUD_PROJECT || 'project-z-e00fd';
const original = Number(process.env.PHOTO_ORIGINAL_BYTES || 0);
const cap = 2048;

function webpSize(buf) {
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  if (chunk === 'VP8L' && buf[20] === 0x2f) { const bits = buf.readUInt32LE(21); return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }; }
  if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  return null;
}
const fail = (msg) => { console.error(`assert-emulator-photo FAIL: ${msg}`); process.exit(1); };

const probeUser = await (await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099'}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"returnSecureToken":true}' })).json();
process.env.EXPO_PUBLIC_FIREBASE_EMULATOR = '1';
await (await import('../src/mediaStorage.js')).createStorageMedia({ auth: async () => ({ uid: probeUser.localId, token: probeUser.idToken }) }).put('assert-probe-p', 'data:image/webp;base64,UklGRg==').catch((error) => fail(`app upload ${error.status || ''} ${error.message || error}`));

function jpegSize(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 8 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}

const listed = await fetch(`http://${fsHost}/v1/projects/${project}/databases/(default)/documents/zenMessages?pageSize=100`, {
  headers: { Authorization: 'Bearer owner' },
});
if (!listed.ok) fail(`emulator firestore ${listed.status}`);
const docs = (await listed.json()).documents || [];
const photos = docs
  .map((doc) => ({ name: doc.name, photo: doc.fields?.photo?.stringValue, at: Number(doc.fields?.createdAt?.integerValue || 0) }))
  .filter((row) => typeof row.photo === 'string' && row.photo.startsWith('zen-media:'))
  .sort((a, b) => b.at - a.at);
if (!photos.length) fail('no zen-media photo message on the Firestore emulator');
const path = photos[0].photo.slice('zen-media:'.length);
const obj = await fetch(`http://${stHost}/v0/b/${project}.appspot.com/o/${encodeURIComponent(path)}?alt=media`, {
  headers: { Authorization: 'Bearer owner' },
});
if (!obj.ok) fail(`emulator storage object missing (${obj.status})`);
const bytes = Buffer.from(await obj.arrayBuffer());
const size = jpegSize(bytes) || webpSize(bytes);
if (!size) fail('uploaded object is not a JPEG or WebP');
const edge = Math.max(size.width, size.height);
if (edge > cap) fail(`long edge ${edge} > ${cap}`);
if (!(original > 0)) fail('PHOTO_ORIGINAL_BYTES required');
if (!(bytes.length < original / 2)) fail(`uploaded ${bytes.length} bytes is not well under original ${original}`);
console.log(`assert-emulator-photo PASS edge=${edge} bytes=${bytes.length} original=${original} path=${path}`);
