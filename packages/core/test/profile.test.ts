import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readProfileChange, readTag, suggestTag, tagProblem } from '../src/profile';

test('a tag is small letters, numbers and _, and nobody passes for us', () => {
  assert.equal(readTag(' @FjellRev '), 'fjellrev');
  for (const ok of ['fjellrev', 'abc', 'a_1', 'x'.repeat(20), 'modern', 'teamwork'])
    assert.equal(tagProblem(ok), undefined, ok);
  const wrong = {
    ab: 'short',
    '': 'short',
    ['x'.repeat(21)]: 'long',
    '1abc': 'letters',
    _abc: 'letters',
    'a b c': 'letters',
  };
  for (const [tag, why] of Object.entries(wrong)) assert.equal(tagProblem(tag), why, tag);
  for (const tag of ['bjørn', 'Fjellrev', 'me@example.test', 'аdmin']) assert.equal(tagProblem(tag), 'letters', tag);
  for (const tag of ['admin', 'admin_1', 'whitelark', 'the_white_lark', 'support24'])
    assert.equal(tagProblem(tag), 'blocked', tag);
});

test('every suggested tag can be used', () => {
  for (let a = 0; a < 1; a += 1 / 24) assert.equal(tagProblem(suggestTag(() => a)), undefined);
  for (let i = 0; i < 500; i++) assert.equal(tagProblem(suggestTag()), undefined);
});

test('a change over the network holds only what we know', () => {
  const avatar = { symbol: 'ski', colour: 'blue' };
  assert.deepEqual(readProfileChange({ tag: 'fjellrev', avatar: { ...avatar, url: 'x' }, email: 'x' }), {
    tag: 'fjellrev',
    avatar,
  });
  assert.deepEqual(readProfileChange({ tag: null, avatar: null }), { tag: null, avatar: null });
  assert.deepEqual(readProfileChange({}), {});
  assert.equal(readProfileChange({ tag: 'admin' }), 'tag');
  for (const v of [null, [], 'x', { tag: 1 }, { avatar: 'ski' }, { avatar: { symbol: 'ski', colour: '#fff' } }])
    assert.equal(readProfileChange(v), undefined);
});
