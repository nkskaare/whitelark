// What the server's answers mean to the user, and where the session is kept (web: the cookie; iOS: the token store).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountClient, AccountError, type Problem } from '../src/account/client';
import type { TokenStore } from '../src/account/token';

type Asked = { url: string; init: RequestInit };
function against(answer: () => Response | Promise<Response>, token?: TokenStore) {
  const asked: Asked[] = [];
  const client = accountClient(
    'https://w',
    token,
    (async (url: string, init: RequestInit) => (asked.push({ url, init }), answer())) as typeof fetch,
  );
  return { client, asked };
}
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers });
const problem = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => assert.fail('no error'),
    (e) => e,
  );
  assert.ok(e instanceof AccountError);
  return e;
};
function memoryToken(value?: string) {
  const store = { value };
  const token: TokenStore = {
    get: async () => store.value,
    set: async (v) => void (store.value = v),
    clear: async () => void (store.value = undefined),
  };
  return { token, store };
}

test('who is signed in, nobody, or no accounts here', async () => {
  const session = (r: Response) => against(() => r).client.session();
  assert.deepEqual(await session(json(200, { user: { email: 'ada@example.test' } })), { email: 'ada@example.test' });
  assert.equal(await session(json(200, null)), undefined);
  assert.equal(await session(json(404, { error: 'no accounts here' })), 'no accounts');
});

test('a server in trouble is never "signed out"', async () => {
  assert.equal((await problem(against(() => json(502, {})).client.session())).problem, 'failed');
  assert.equal((await problem(against(() => new Response('<html>')).client.session())).problem, 'failed');
  assert.equal((await problem(against(() => Promise.reject(new Error('x'))).client.session())).problem, 'offline');
});

test('refusals, in terms of what to do next', async () => {
  const cases: [Response, Problem][] = [
    [json(400, { code: 'INVALID_OTP' }), 'code'],
    [json(400, { code: 'OTP_EXPIRED' }), 'code'],
    [json(403, { code: 'TOO_MANY_ATTEMPTS' }), 'spent'],
    [json(400, { code: 'INVALID_EMAIL' }), 'address'],
    [json(400, { code: 'SESSION_EXPIRED' }), 'again'],
    [json(401, { code: 'UNAUTHORIZED' }), 'out'],
    [json(400, { code: 'TAG_INVALID' }), 'tag'],
    [json(409, { code: 'TAG_TAKEN' }), 'taken'],
    [json(502, { error: 'the mail was not sent' }), 'mail'],
    [json(500, {}), 'failed'],
  ];
  for (const [r, want] of cases)
    assert.equal((await problem(against(() => r).client.signIn('a@example.test', '1'))).problem, want);
  const busy = await problem(against(() => json(429, {}, { 'Retry-After': '3541' })).client.sendCode('a@example.test'));
  assert.deepEqual([busy.problem, busy.minutes], ['busy', 60]);
});

test('the web sends its cookie, never a token', async () => {
  const { client, asked } = against(() => json(200, { user: { email: 'a@example.test' } }));
  await client.signIn('a@example.test', '123456');
  assert.equal(asked[0]!.init.credentials, 'same-origin');
  assert.equal(new Headers(asked[0]!.init.headers).get('Authorization'), null);
});

test('the iOS app keeps the token, sends it, and forgets it when signed out', async () => {
  const { token, store } = memoryToken();
  const { client, asked } = against(
    () => json(200, { user: { email: 'a@example.test' } }, { 'set-auth-token': 't.s' }),
    token,
  );
  await client.signIn('a@example.test', '123456');
  assert.equal(store.value, 't.s');
  await client.session();
  assert.equal(new Headers(asked[1]!.init.headers).get('Authorization'), 'Bearer t.s');
  assert.equal(asked[1]!.init.credentials, 'omit');
  await client.signOut();
  assert.equal(store.value, undefined);
});
