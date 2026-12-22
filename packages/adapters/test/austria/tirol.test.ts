// Tirol's place names: a saved real answer (Großglockner, Olperer and Zugspitze, 2026-12-22).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rankPlaces } from '@whitelark/core';
import { TirolPlaces, placesFromTirol, type TirolAnswer } from '../../src/austria/tirol';

const saved = (): TirolAnswer =>
  JSON.parse(readFileSync(new URL('../fixtures/tirol-names.json', import.meta.url), 'utf8'));

test('kinds from the code, heights and municipality; the town hall left out', () => {
  const p = placesFromTirol(saved());
  assert.ok(!p.some((x) => x.name.startsWith('Gemeindeamt')));
  const [first] = rankPlaces('grossglockner', [p]);
  assert.deepEqual(
    [first.place.name, first.place.kind, first.place.sourceKind, first.place.heightM, first.place.context],
    ['Großglockner', 'peak', 'Berg', 3798, 'Kals am Großglockner'],
  );
  const kind = (name: string) => p.find((x) => x.name === name)?.kind;
  assert.deepEqual(['Olperer', 'Olpererhütte', 'Olpererferner'].map(kind), ['peak', 'hut', 'glacier']);
  assert.equal(p.find((x) => x.name === 'Zugspitze')?.sourceKind, 'Berg');
});

test('search: the start and anywhere, then loosely (ss for ß); an error inside a 200 throws', async () => {
  const seen: string[] = [],
    real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const where = new URL(new Request(input, init).url).searchParams.get('where')!;
    seen.push(where);
    return Response.json(where.includes('busy') ? { error: { code: 429, message: 'busy' } } : { features: [] });
  };
  try {
    const s = new TirolPlaces();
    await s.search({ text: 'grossglockner' });
    assert.deepEqual(seen, [
      "UPPER(NAME) LIKE UPPER('grossglockner%')",
      "UPPER(NAME) LIKE UPPER('%grossglockner%')",
      "UPPER(NAME) LIKE UPPER('%gr_%gl_ckn_r%')",
    ]);
    await s.search({ text: "o'%x" });
    assert.equal(seen[3], "UPPER(NAME) LIKE UPPER('o'' x%')");
    await assert.rejects(s.search({ text: 'busy' }), (e: { status?: number }) => e.status === 429);
  } finally {
    globalThis.fetch = real;
  }
});
