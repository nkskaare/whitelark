// Tags and avatars: one person's only, changed by nobody else, and gone with the account.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { server } from './server';

const ADA = 'ada@example.test',
  EVE = 'eve@example.test',
  avatar = { symbol: 'ski', colour: 'blue' };
const set = (s: ReturnType<typeof server>, headers: Record<string, string>, body: object = {}) =>
  s.call('/profile', { body, headers });

test('a tag and an avatar are kept, changed one at a time, and taken away', async () => {
  const s = server(),
    ada = await s.signIn(ADA);
  assert.deepEqual((await set(s, ada)).body, {});
  assert.equal(s.count('profiles'), 0, 'asking writes nothing');
  assert.deepEqual((await set(s, ada, { tag: 'fjellrev' })).body, { tag: 'fjellrev' });
  assert.deepEqual((await set(s, ada, { avatar })).body, { tag: 'fjellrev', avatar });
  const phone = await s.signIn(ADA);
  const seen = await set(s, phone);
  assert.deepEqual([seen.body, seen.headers.get('Cache-Control')], [{ tag: 'fjellrev', avatar }, 'no-store']);
  assert.deepEqual((await set(s, phone, { tag: 'snowy_owl' })).body, { tag: 'snowy_owl', avatar });
  assert.deepEqual((await set(s, ada, { tag: null, avatar: null })).body, {});
});

test('a tag is one person’s, until they let it go', async () => {
  const s = server(),
    ada = await s.signIn(ADA),
    eve = await s.signIn(EVE);
  await set(s, ada, { tag: 'fjellrev' });
  assert.equal((await set(s, ada, { tag: 'fjellrev' })).status, 200, 'the same again');
  const taken = await set(s, eve, { tag: 'fjellrev', avatar });
  assert.deepEqual([taken.status, taken.body.code], [409, 'TAG_TAKEN']);
  assert.doesNotMatch(JSON.stringify(taken.body), /ada/);
  assert.deepEqual((await set(s, eve)).body, {}, 'all or nothing');
  await set(s, ada, { tag: 'snowy_owl' });
  assert.equal((await set(s, eve, { tag: 'fjellrev' })).status, 200);
  assert.deepEqual((await set(s, ada)).body, { tag: 'snowy_owl' });
  // Two at once: one gets it.
  const both = await Promise.all([set(s, ada, { tag: 'lynx' }), set(s, eve, { tag: 'lynx' })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
});

test('what cannot be a tag or an avatar is refused', async () => {
  const s = server(),
    ada = await s.signIn(ADA);
  for (const tag of ['admin', 'Fjellrev', 'me@example.test', 'ab', '']) {
    const res = await set(s, ada, { tag });
    assert.deepEqual([res.status, res.body.code], [400, 'TAG_INVALID'], tag);
  }
  assert.equal((await set(s, ada, { avatar: { symbol: 'https://x.test/a.png', colour: 'blue' } })).status, 400);
  assert.equal(s.count('profiles'), 0);
});

test('only the signed-in user, from our own pages, and not without end', async () => {
  const s = server();
  assert.equal((await set(s, {}, { tag: 'fjellrev' })).status, 401);
  const ada = await s.signIn(ADA);
  assert.equal((await set(s, { ...ada, Origin: 'https://evil.test' }, { tag: 'fjellrev' })).status, 403);
  assert.equal((await s.call('/profile', { headers: ada })).status, 404, 'a GET a link could make');
  for (let i = 0; i < 120; i++) assert.equal((await set(s, ada)).status, 200);
  assert.equal((await set(s, ada)).status, 429);
});

test('deleting the account takes them too', async () => {
  const s = server(),
    ada = await s.signIn(ADA),
    eve = await s.signIn(EVE);
  await set(s, ada, { tag: 'fjellrev', avatar });
  await set(s, eve, { avatar });
  assert.equal((await s.call('/delete-user', { body: {}, headers: ada })).status, 200);
  assert.equal(s.count('profiles'), 1);
  assert.equal((await set(s, eve, { tag: 'fjellrev' })).status, 200);
});
