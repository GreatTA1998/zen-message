import assert from 'node:assert/strict';
import test from 'node:test';
import { authorized, handleDigestCron } from './digestCron.js';

const req = (auth) => new Request('https://zen-message.com/api/cron/digest', { headers: auth ? { authorization: auth } : {} });

test('cron auth: Vercel bearer secret when configured; open when not (job only releases what is due)', () => {
  assert.equal(authorized(req(), ''), true);
  assert.equal(authorized(req('Bearer s3cret'), 's3cret'), true);
  assert.equal(authorized(req('Bearer nope'), 's3cret'), false);
  assert.equal(authorized(req(), 's3cret'), false);
});

test('cron handler reports released/retried/push failures and never throws', async () => {
  const ok = await handleDigestCron(req('Bearer k'), { secret: 'k', cutover: async () => false, run: async () => ({ released: ['PPX'], retried: 1, pushes: [{ status: 'ok' }, { status: 'retry' }] }) });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, skipped: false, released: 1, retried: 1, pushFailures: 1 });
  const idle = await handleDigestCron(req(), { secret: '', cutover: async () => false, run: async () => ({ skipped: true, released: [], retried: 0, pushes: [] }) });
  assert.deepEqual(await idle.json(), { ok: true, skipped: true, released: 0, retried: 0, pushFailures: 0 });
  const denied = await handleDigestCron(req(), { secret: 'k', cutover: async () => false, run: async () => assert.fail('must not run') });
  assert.equal(denied.status, 401);
  const boom = await handleDigestCron(req(), { secret: '', cutover: async () => false, run: async () => { throw Object.assign(new Error('x'), { code: 'ABORTED' }); } });
  assert.equal(boom.status, 500);
});

test('digest cron skips once zenMeta/cutover exists (P5); does not run the blob tick', async () => {
  const skipped = await handleDigestCron(req(), {
    secret: '',
    cutover: async () => true,
    run: async () => assert.fail('must not run after cutover'),
  });
  assert.equal(skipped.status, 200);
  assert.deepEqual(await skipped.json(), { ok: true, skipped: true, cutover: true, released: 0, retried: 0, pushFailures: 0 });
});
