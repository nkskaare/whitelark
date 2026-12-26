// What the accounts Worker opens, and to whom. Signing in itself needs the database (docs/PLAN-accounts.md, step 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accounts, type Env } from '../src/worker';

/** A database that must not be asked. */
const untouched = new Proxy({}, { get: () => assert.fail('asked the database') }) as D1Database;
const env: Env = {
  ACCOUNTS_DB: untouched,
  ACCOUNTS_SECRET: 'test-only-0123456789abcdef0123456789',
  ACCOUNTS_MAIL: 'log',
  ACCOUNTS_ORIGINS: 'https://app.test, capacitor://localhost',
};

test('no accounts unless the database, the secret and the mail are all set', async () => {
  for (const missing of ['ACCOUNTS_DB', 'ACCOUNTS_SECRET', 'ACCOUNTS_MAIL'] as const) {
    const res = await accounts.request('/api/account/get-session', {}, { ...env, [missing]: undefined });
    assert.equal(res.status, 404, missing);
    assert.deepEqual(await res.json(), { error: 'no accounts here' });
  }
});

test("the library's other endpoints are closed", async () => {
  for (const [method, path] of [
    ['POST', '/sign-up/email'],
    ['POST', '/update-user'],
    ['GET', '/list-sessions'],
    ['GET', '/sign-out'],
  ] as const) {
    const res = await accounts.request(`/api/account${path}`, { method }, env);
    assert.equal(res.status, 404, `${method} ${path}`);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
  }
});

test('only our own addresses may ask from a page', async () => {
  const from = async (origin: string) =>
    (
      await accounts.request('/api/account/get-session', { method: 'OPTIONS', headers: { Origin: origin } }, env)
    ).headers.get('Access-Control-Allow-Origin');
  assert.equal(await from('capacitor://localhost'), 'capacitor://localhost');
  assert.equal(await from('https://app.test'), 'https://app.test');
  assert.equal(await from('https://evil.test'), null);
});
