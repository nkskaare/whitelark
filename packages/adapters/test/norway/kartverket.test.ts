// Kartverket's place names: saved real answers (api.kartverket.no/stedsnavn/v1/navn, 2026-12-20).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rankPlaces } from '@whitelark/core';
import { KartverketPlaces, placesFromKartverket, type SsrAnswer } from '../../src/norway/kartverket';

const json = (f: string): SsrAnswer => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8'));

test('a start: active names as places, the address and the sea left out, kinds in our words', () => {
  const p = placesFromKartverket(json('kartverket-galdh.json'));
  assert.deepEqual(
    p.map((x) => [x.name, x.kind, x.sourceKind]),
    [
      ['Galdhøe', 'peak', 'Fjell'],
      ['Galdhøpiggen', 'peak', 'Fjell'],
      ['Vesle Galdhøpiggen', 'peak', 'Fjell'],
    ],
    'the historical Galdhøpiggen in Porsgrunn, a holm and a skerry in the sea, and a road are left out',
  );
  const g = p.find((x) => x.name === 'Galdhøpiggen')!;
  assert.equal(g.id, 'ssr:313058');
  assert.deepEqual(g.at, { lat: 61.63644, lon: 8.31248 });
  assert.equal(g.context, 'Lom, Innlandet');
  assert.equal(g.source, 'kartverket-names');
});

test('a typo (fuzzy): ranked, the peak first', () => {
  const p = placesFromKartverket(json('kartverket-galdhopiggen-fuzzy.json'));
  assert.ok(!p.some((x) => x.sourceKind === 'Adressenavn'));
  assert.ok(p.some((x) => x.kind === 'farm' && x.sourceKind === 'Seter/støl'));
  const ranked = rankPlaces('galdhopiggen', [p], { lat: 61.84, lon: 8.57 });
  assert.equal(ranked[0].place.id, 'ssr:313058');
  assert.equal(ranked[0].match.quality, 'exact', 'ø typed as o');
});

test('another name of the same place goes into alt', () => {
  const p = placesFromKartverket({
    navn: [
      { ...json('kartverket-galdh.json').navn![1], skrivemåte: 'Galdhøpiggen', språk: 'Norsk' },
      { ...json('kartverket-galdh.json').navn![1], skrivemåte: 'Galdhøpiggen-sámegillii', språk: 'Nordsamisk' },
    ],
  });
  assert.equal(p.length, 1);
  assert.deepEqual(p[0].alt, ['Galdhøpiggen-sámegillii']);
});

test('search: the start first, a typo only when the start found few, our User-Agent; a refusal throws', async () => {
  const seen: Request[] = [],
    real = globalThis.fetch;
  const answers: Record<string, string> = {
    'galdh*': 'kartverket-galdh.json',
    galdhopiggen: 'kartverket-galdhopiggen-fuzzy.json',
  };
  globalThis.fetch = async (input, init) => {
    const r = new Request(input, init);
    seen.push(r);
    const sok = new URL(r.url).searchParams.get('sok')!;
    if (sok === 'busy*') return new Response('', { status: 429 });
    const f = answers[sok];
    return f ? new Response(readFileSync(new URL(`../fixtures/${f}`, import.meta.url))) : Response.json({ navn: [] });
  };
  try {
    const k = new KartverketPlaces('test-agent');
    assert.equal((await k.search({ text: ' galdh ' })).length, 3);
    assert.equal(seen.length, 2, 'three found: a typo is tried too');
    assert.equal(seen[1].url.includes('fuzzy=true'), true);
    seen.length = 0;
    await k.search({ text: 'gal' });
    assert.equal(seen.length, 1, 'under five letters: no typo search');
    assert.equal(seen[0].headers.get('User-Agent'), 'test-agent');
    assert.equal(new URL(seen[0].url).searchParams.get('treffPerSide'), '50');

    seen.length = 0;
    const p = await k.search({ text: 'galdhopiggen' });
    assert.deepEqual(
      seen.map((r) => [new URL(r.url).searchParams.get('sok'), new URL(r.url).searchParams.get('fuzzy')]),
      [
        ['galdhopiggen*', null],
        ['galdhopiggen', 'true'],
      ],
    );
    assert.ok(p.some((x) => x.id === 'ssr:313058'));
    assert.deepEqual(await k.search({ text: '**' }), [], 'only wildcards: nothing asked');
    await assert.rejects(k.search({ text: 'busy' }), (e: { status?: number }) => e.status === 429);
  } finally {
    globalThis.fetch = real;
  }
});
