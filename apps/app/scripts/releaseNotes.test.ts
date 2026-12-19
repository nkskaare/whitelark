import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareIds,
  formatRelease,
  joinFragments,
  nextId,
  parseFragment,
  parseRelease,
  releaseBody,
  type Release,
} from '../src/releaseNotesFormat';
import { readFragments, readReleases } from './notes';

test('ids compare as numbers', () => {
  assert.ok(compareIds('0.64', '0.7') > 0);
  assert.ok(compareIds('1.0', '0.99') > 0);
  assert.equal(nextId('0.64'), '0.65');
  assert.equal(nextId('0.9'), '0.10');
});

test('a release reads back as written', () => {
  const r: Release = {
    id: '0.60',
    date: '2026-12-18',
    title: 'Austria, first: the weather',
    items: ['One: two', '"Quoted" and [bracketed] #hash'],
    infra: { refetch: ['meteoswiss_icon_ch1', 'meteoswiss_icon_ch2'], note: 'Box: 43.2,1.5,49.5,16.8.', manual: true },
  };
  assert.deepEqual(parseRelease('0.60', formatRelease(r)), r);
  assert.match(formatRelease(r), /^title: "Austria, first: the weather"$/m);
  assert.match(formatRelease({ ...r, title: 'Routes' }), /^title: Routes$/m);
});

test('a long item wraps onto the next lines', () => {
  assert.deepEqual(parseFragment('- one\n  carries on\n\n- two\n').items, ['one carries on', 'two']);
});

test('a note for the next release has only infra in front matter', () => {
  assert.throws(() => parseFragment('---\ntitle: x\n---\n- a\n'), /only infra/);
  assert.throws(() => parseFragment('---\ninfra:\n  refetch: x\n---\n- a\n'), /infra/);
  assert.deepEqual(parseFragment('---\ninfra:\n  refetch: [a, b]\n---\n- a\n').infra, { refetch: ['a', 'b'] });
});

test('notes join into one release, infra marks merged', () => {
  const r = joinFragments(
    [
      { items: ['a'], infra: { refetch: ['x'], note: 'One.' } },
      { items: ['b', 'c'] },
      { items: ['d'], infra: { refetch: ['x', 'y'], note: 'Two.', manual: true } },
    ],
    '0.65',
    '2026-12-20',
    'T',
  );
  assert.deepEqual(r, {
    id: '0.65',
    date: '2026-12-20',
    title: 'T',
    items: ['a', 'b', 'c', 'd'],
    infra: { refetch: ['x', 'y'], note: 'One. Two.', manual: true },
  });
  assert.equal(joinFragments([{ items: ['a'] }], '0.65', '2026-12-20', 'T').infra, undefined);
  assert.match(releaseBody(r), /### For self-hosters[\s\S]*`x`, `y`[\s\S]*by hand/);
});

test('the real release notes all read', () => {
  const all = readReleases();
  assert.ok(all.length > 60);
  assert.equal(new Set(all.map((r) => r.id)).size, all.length);
  assert.deepEqual(all.find((r) => r.id === '0.60')?.infra?.refetch, ['meteoswiss_icon_ch1', 'meteoswiss_icon_ch2']);
  readFragments();
});
