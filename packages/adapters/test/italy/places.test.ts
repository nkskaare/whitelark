// Italy's place names: saved real answers from IGMI and from South Tyrol (2026-12-22; areas cut down to their boxes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rankPlaces } from '@whitelark/core';
import { IgmiPlaces, middle, placesFromIgmi, tidyName, type IgmiAnswer } from '../../src/italy/igmi';
import { SouthTyrolPlaces, placesFromSouthTyrol, type SouthTyrolAnswer } from '../../src/italy/southtyrol';

const saved = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));

/** Runs `f` with fetch answering `answer`; the addresses asked. */
async function asked(answer: (u: URL) => Response, f: () => Promise<void>): Promise<URL[]> {
  const seen: URL[] = [],
    real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const u = new URL(new Request(input, init).url);
    seen.push(u);
    return answer(u);
  };
  try {
    await f();
  } finally {
    globalThis.fetch = real;
  }
  return seen;
}

test("IGMI's capitals in mixed letters", () => {
  assert.equal(tidyName('COLLE DEI VEYS'), 'Colle dei Veys');
  assert.equal(tidyName("PASSO DELL'ORTLES"), "Passo dell'Ortles");
  assert.equal(tidyName('RIF.MARMOLADA'), 'Rif.Marmolada');
  assert.equal(tidyName('M.TE ROSA'), 'M.te Rosa');
  assert.equal(tidyName('Fiè allo Sciliar'), 'Fiè allo Sciliar');
});

test('the middle of an area, and a point on a line', () => {
  const area = [
    [
      [10, 46],
      [12, 46],
      [12, 47],
      [10, 46],
    ],
  ];
  assert.deepEqual(middle({ type: 'Polygon', coordinates: area }), { lat: 46.5, lon: 11 });
  const line = [
    [10, 46],
    [10, 47],
    [12, 47],
  ];
  assert.deepEqual(middle({ type: 'LineString', coordinates: line }), { lat: 47, lon: 10 });
});

test('Gran Paradiso: the peak first, its glacier kept beside it; parks and campsites left out', () => {
  const p = placesFromIgmi(saved<IgmiAnswer>('igmi-gran-paradiso'));
  assert.ok(!p.some((x) => /Parco|Camp/.test(x.name)));
  const ranked = rankPlaces('gran paradiso', [p], { lat: 45.5, lon: 7.3 });
  assert.deepEqual(
    ranked.slice(0, 2).map((h) => [h.place.name, h.place.kind, h.place.sourceKind]),
    [
      ['Gran Paradiso', 'peak', 'monti'],
      ['Gran Paradiso', 'glacier', 'Ghiacciaio-nevaio perenne'],
    ],
  );
  // The summit is at 45.5173, 7.2672: the source's box lies beside it.
  assert.ok(Math.abs(ranked[0].place.at.lat - 45.5173) < 5e-3 && Math.abs(ranked[0].place.at.lon - 7.2672) < 5e-3);
  assert.match(ranked[0].place.id, /^igmi:3383B22C-/);
});

test('IGMI search: names that start with the text, and later words; markup escaped; a refusal throws', async () => {
  const s = new IgmiPlaces();
  const seen = await asked(
    () => Response.json(saved<IgmiAnswer>('igmi-gran-paradiso')),
    async () => {
      const p = await s.search({ text: 'gran paradiso' });
      assert.equal(new Set(p.map((x) => x.id)).size, p.length, 'once each');
    },
  );
  const names = seen.map((u) => /<Literal>(.*?)<\/Literal>/.exec(u.searchParams.get('filter')!)![1]);
  // The last vowel open for an accent; four or fewer hits are asked for again with every vowel open.
  assert.deepEqual(names, ['gran paradis.*', '* gran paradis.*', '*gr.n p.r.d.s.*']);
  const odd = await asked(
    () => Response.json({ features: [] }),
    async () => void (await s.search({ text: '<b>&*!' })),
  );
  assert.match(odd[0].searchParams.get('filter')!, /<Literal>&lt;b&gt;&amp;\*<\/Literal>/);
  await asked(
    () => new Response('', { status: 429 }),
    () => assert.rejects(s.search({ text: 'rosa' }), (e: { status?: number }) => e.status === 429),
  );
});

test('South Tyrol: German first, Italian matched too, height and municipality; short forms written out', () => {
  const p = placesFromSouthTyrol(saved<SouthTyrolAnswer>('southtyrol-ortler'));
  const ortler = p.find((x) => x.name === 'Ortler')!;
  assert.deepEqual(ortler.alt, ['Ortles']);
  assert.equal(ortler.kind, 'peak');
  assert.equal(ortler.heightM, 3905);
  assert.equal(ortler.context, 'Stilfs / Stelvio');
  assert.deepEqual(p.find((x) => x.name === 'Ortlerpass')?.alt, ["Passo dell'Ortles"]);
  const [town] = placesFromSouthTyrol(saved<SouthTyrolAnswer>('southtyrol-bruneck'));
  assert.deepEqual([town.name, town.alt, town.kind], ['Bruneck', ['Brunico'], 'town']);
});

test('South Tyrol search: points and areas, quotes doubled, wildcards out', async () => {
  const seen = await asked(
    () => Response.json({ features: [] }),
    async () => void (await new SouthTyrolPlaces().search({ text: "dell'%x_" })),
  );
  assert.deepEqual(
    seen.slice(0, 2).map((u) => u.searchParams.get('typeNames')),
    ['p_bz-GeographicalNames:Points', 'p_bz-GeographicalNames:Polygons'],
  );
  assert.match(seen[0].searchParams.get('cql_filter')!, /^NAME_DE ILIKE '%dell'' x%' OR /);
});
