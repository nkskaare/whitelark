// Signing in, as the app does it, over a real database: codes, limits, sessions, and one user kept from another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP, server } from './server';

const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

test('a code by mail signs in, once', async () => {
  const s = server();
  await s.send('ada@example.test');
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0]!.to, 'ada@example.test');
  assert.match(s.sent[0]!.text!, new RegExp(`^${s.code()}\n`));
  const res = await s.enter('ada@example.test', s.code());
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Set-Cookie')!, /HttpOnly/);
  assert.match(res.headers.get('Set-Cookie')!, /Secure/);
  for (const cookie of res.headers.getSetCookie())
    assert.match(cookie, /Path=\/api\/account(;|$)/, 'to the accounts only');
  assert.equal(res.headers.get('set-auth-token'), null, 'a page never sees the token');
  assert.equal((await s.enter('ada@example.test', s.code())).status, 400, 'used');
});

test('a wrong code is refused, and after three so is the right one', async () => {
  const s = server();
  await s.send('ada@example.test');
  const code = s.code();
  for (let i = 0; i < 3; i++) assert.equal((await s.enter('ada@example.test', wrong(code))).status, 400);
  const res = await s.enter('ada@example.test', code);
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'TOO_MANY_ATTEMPTS');
  assert.equal(s.count('user'), 0);
});

test('an old code is refused, and forgotten with its address', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T12:00:00Z') });
  const s = server();
  await s.send('ada@example.test');
  const code = s.code();
  t.mock.timers.tick(5 * 60_000 + 1000);
  const res = await s.enter('ada@example.test', code);
  assert.equal(res.status, 400);
  await s.send('eve@example.test');
  await Promise.all(s.work);
  const left = s.db.prepare('select identifier from verification').all() as { identifier: string }[];
  assert.deepEqual(
    left.map((r) => r.identifier.includes('ada@')),
    [false],
  );
});

test('a code sent to one address does not open another', async () => {
  const s = server();
  await s.signIn('ada@example.test');
  await s.send('eve@example.test');
  assert.equal((await s.enter('ada@example.test', s.code())).status, 400);
});

test('codes are limited per address and per sender, and counted without either', async () => {
  const s = server();
  for (let i = 0; i < 5; i++) assert.equal((await s.send('ada@example.test', `192.0.2.${i}`)).status, 200);
  const sixth = await s.send('Ada@Example.test', '192.0.2.77');
  assert.equal(sixth.status, 429);
  assert.ok(Number(sixth.headers.get('Retry-After')) > 3500);
  for (let i = 0; i < 10; i++) assert.equal((await s.send(`p${i}@example.test`, '198.51.100.1')).status, 200);
  assert.equal((await s.send('p11@example.test', '198.51.100.1')).status, 429);
  assert.equal((await s.send('p11@example.test', '198.51.100.2')).status, 200, 'another sender may');
  const kept = JSON.stringify([
    s.db.prepare('select * from limits').all(),
    s.db.prepare('select * from session').all(),
  ]);
  assert.doesNotMatch(kept, /192\.0\.2|198\.51|example/);
});

test('sign-in tries are limited per sender', async () => {
  const s = server();
  for (let i = 0; i < 30; i++) await s.enter('ada@example.test', '123456');
  assert.equal((await s.enter('ada@example.test', '123456')).status, 429);
});

test('the answer does not tell whether an address has an account', async () => {
  const s = server();
  await s.signIn('ada@example.test');
  const [known, unknown] = [await s.send('ada@example.test'), await s.send('eve@example.test')];
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
});

test('each session is its own user, and signing out ends only that one', async () => {
  const s = server();
  const ada = await s.signIn('ada@example.test'),
    phone = await s.signIn('ada@example.test'),
    eve = await s.signIn('eve@example.test');
  assert.equal(await s.who(ada), 'ada@example.test');
  assert.equal(await s.who(eve), 'eve@example.test');
  assert.equal(await s.who({}), undefined);
  const out = await s.call('/sign-out', { body: {}, headers: ada });
  assert.equal(out.status, 200);
  assert.match(out.headers.getSetCookie()[0]!, /Max-Age=0.*Path=\/api\/account/, 'the same cookie is cleared');
  assert.equal(await s.who(ada), undefined);
  assert.equal(await s.who(phone), 'ada@example.test');
  assert.equal(await s.who(eve), 'eve@example.test');
});

test('deleting an account takes its sessions, and nobody else', async () => {
  const s = server();
  const ada = await s.signIn('ada@example.test'),
    phone = await s.signIn('ada@example.test'),
    eve = await s.signIn('eve@example.test');
  assert.equal((await s.call('/delete-user', { body: {} })).status, 401, 'signed out');
  assert.equal((await s.call('/delete-user', { body: {}, headers: ada })).status, 200);
  assert.equal(await s.who(phone), undefined);
  assert.equal(await s.who(eve), 'eve@example.test');
  assert.deepEqual([s.count('user'), s.count('session')], [1, 1]);
  assert.doesNotMatch(JSON.stringify(s.db.prepare('select * from user').all()), /ada@/);
});

test('deleting needs a sign-in from the last day', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T12:00:00Z') });
  const s = server();
  const ada = await s.signIn('ada@example.test');
  t.mock.timers.tick(25 * 3600_000);
  const res = await s.call('/delete-user', { body: {}, headers: ada });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'SESSION_EXPIRED');
  assert.equal((await s.call('/delete-user', { body: {}, headers: await s.signIn('ada@example.test') })).status, 200);
});

test('the iOS app gets a signed token; the one in the database opens nothing', async () => {
  const s = server();
  await s.send('ada@example.test');
  const res = await s.enter('ada@example.test', s.code(), { Origin: APP });
  const token = res.headers.get('set-auth-token')!;
  assert.equal(await s.who({ Authorization: `Bearer ${token}`, Origin: APP }), 'ada@example.test');
  const { token: raw } = s.db.prepare('select token from session').get() as { token: string };
  assert.equal(await s.who({ Authorization: `Bearer ${raw}`, Origin: APP }), undefined);
});

test('another site cannot sign anyone out', async () => {
  const s = server();
  const ada = await s.signIn('ada@example.test');
  const res = await s.call('/sign-out', { body: {}, headers: { ...ada, Origin: 'https://evil.test' } });
  assert.equal(res.status, 403);
  assert.equal(await s.who(ada), 'ada@example.test');
});

test('a mail that could not be sent is an error, not a success', async () => {
  const s = server({
    EMAIL: { send: () => Promise.reject(new Error('E_RATE_LIMIT_EXCEEDED')) } as unknown as SendEmail,
  });
  assert.equal((await s.send('ada@example.test')).status, 502);
});

test('Cloudflare mail without a sender address: no accounts', async () => {
  const s = server({ ACCOUNTS_MAIL_FROM: undefined });
  assert.equal((await s.send('ada@example.test')).status, 404);
});
