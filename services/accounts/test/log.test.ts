// The log (log.ts): one line per failure, with the route's pattern, and never an address, an id or a code.
import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker';

afterEach(() => mock.restoreAll());

test('a database that fails: a line with the pattern, and nothing about who or what was asked', async () => {
  const lines: Record<string, unknown>[] = [];
  mock.method(console, 'error', (l: Record<string, unknown>) => void lines.push(l));
  const broken = () => {
    throw new Error('no such account: mia@example.test');
  };
  const env = {
    ACCOUNTS_DB: { prepare: broken, batch: broken },
    ACCOUNTS_SECRET: 'x'.repeat(40),
    ACCOUNTS_MAIL: 'log',
    SHARING: 'on',
  };
  const id = '3f2b8c1e-0000-4000-8000-1234567890ab';
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  for (const [address, endpoint] of [
    [`/api/routes/user/person/${id}`, '/api/routes/user/person/:id'],
    [`/api/account/hearts?route=user:${id}`, '/api/account/hearts'],
  ]) {
    lines.length = 0;
    const res = await worker.fetch(
      new Request(`https://w${address}`, { headers: { Cookie: 'session=hidden' } }) as never,
      env as never,
      ctx as never,
    );
    assert.equal(res.status, 500);
    assert.equal(lines.length, 1);
    assert.deepEqual([lines[0].service, lines[0].endpoint, lines[0].status], ['accounts', endpoint, 500]);
    assert.doesNotMatch(JSON.stringify(lines), new RegExp(`${id}|example\\.test|hidden`));
  }
});
