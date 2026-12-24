// The log lines kept on the device and the text someone copies (src/log/kept.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Line } from '@whitelark/log';
import { browserLogger } from '@whitelark/log/browser';
import { browserName, Kept, linesText, MAX_LINES } from '../src/log/kept';

const storage = () => {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};
const NOW = Date.UTC(2026, 11, 23, 12);
const line = (message: string, time = NOW, more = {}): Line => ({
  time,
  level: 'warn',
  service: 'app',
  message,
  ...more,
});

test('the last 300 lines are kept, and are there after a reload', () => {
  const s = storage(),
    k = new Kept(s, () => NOW);
  for (let i = 0; i < 400; i++) k.add(line(`line ${i}`));
  k.save();
  const again = new Kept(s, () => NOW).lines();
  assert.equal(again.length, MAX_LINES);
  assert.equal(again[0].message, 'line 100');
  assert.equal(again.at(-1)!.message, 'line 399');
});

test('one fault in many requests at once is one line', () => {
  const k = new Kept(storage(), () => NOW);
  for (let i = 0; i < 30; i++)
    k.add(line('did not answer', NOW, { err: { message: 'Failed to fetch', stack: `at Promise.all (index ${i})` } }));
  assert.equal(k.lines().length, 1);
  assert.equal((k.lines()[0] as { times?: number }).times, 30);
});

test('lines older than a week go', () => {
  const s = storage(),
    k = new Kept(s, () => NOW);
  k.add(line('old', NOW - 8 * 86400e3));
  k.add(line('new', NOW - 6 * 86400e3));
  k.save();
  assert.deepEqual(
    new Kept(s, () => NOW).lines().map((l) => l.message),
    ['new'],
  );
});

test('the same line again and again is one with a count, also with another between', () => {
  const k = new Kept(storage(), () => NOW);
  for (let i = 0; i < 50; i++) {
    k.add(line('tiles did not load', NOW + i));
    k.add(line('stations did not load', NOW + i));
  }
  k.add(line('tiles did not load', NOW, { status: 500 }));
  assert.deepEqual(
    k.lines().map((l) => [l.message, l.times, l.time - NOW]),
    [
      ['tiles did not load', 50, 49],
      ['stations did not load', 50, 49],
      ['tiles did not load', undefined, 0],
    ],
  );
});

test('it never takes the storage that routes and views need, nor fails without storage', () => {
  const s = storage(),
    k = new Kept(s, () => NOW);
  for (let i = 0; i < MAX_LINES; i++) k.add(line(`${i} ${'x'.repeat(5000)}`));
  k.save();
  assert.ok([...s.m.values()][0].length <= 300_000);
  assert.ok(k.lines().at(-1)!.message.startsWith('299 '));
  const no = () => {
    throw new Error('blocked');
  };
  const blocked = new Kept({ getItem: no, setItem: no, removeItem: no }, () => NOW);
  blocked.add(line('x'));
  blocked.save();
  assert.equal(blocked.lines().length, 1);
  blocked.clear();
  assert.equal(blocked.lines().length, 0);
});

test('clearing empties the device too', () => {
  const s = storage(),
    k = new Kept(s, () => NOW);
  k.add(line('x'));
  k.save();
  k.clear();
  assert.equal(s.m.size, 0);
});

test('the text to copy: the error with its stack and cause, and no place from its address', () => {
  const k = new Kept(storage(), () => NOW);
  const log = browserLogger({ service: 'app', version: '0.65 abc1234' }, (l) => k.add({ ...l, time: NOW }));
  const err = new TypeError('failed https://whitelark.app/api/conditions/cells?bbox=61.6123,8.3123,61.7,8.4', {
    cause: new Error('timed out'),
  });
  log.error('uncaught error', { err, part: 'map' });
  const text = linesText(k.lines());
  assert.match(
    text,
    /^2026-12-23 12:00:00 ERROR uncaught error {2}part=map {2}\(0\.65 abc1234\)\n {2}TypeError: failed/,
  );
  assert.match(text, /log\.test\.ts:\d+:\d+/);
  assert.match(text, /because of:\n {4}Error: timed out/);
  assert.doesNotMatch(text, /61\.6|8\.3/);
});

test('the browser and system in short form', () => {
  const cases = {
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1':
      'Safari 18, iOS',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148':
      'WebKit 605, iOS',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36':
      'Chrome 143, macOS',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0':
      'Edge 143, Windows',
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36':
      'Chrome 143, Android',
    'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0': 'Firefox 146, Linux',
    'something else': 'another browser, another system',
  };
  for (const [agent, name] of Object.entries(cases)) assert.equal(browserName(agent), name);
});
