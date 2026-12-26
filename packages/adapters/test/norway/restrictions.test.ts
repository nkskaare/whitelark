// Norway's closed protected areas: a saved real answer (Miljødirektoratet, Fokstumyra, 2026-12-26).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closedFromNorway, NorwayRestrictions, type NorwegianRestriction } from '../../src/norway/restrictions';

const saved = readFileSync(new URL('../fixtures/norway-closed.json', import.meta.url), 'utf8');
const box = { south: 62.02, west: 9.14, north: 62.18, east: 9.32 };

async function answering<T>(answer: () => Response, run: () => Promise<T>) {
  const real = globalThis.fetch,
    seen: URL[] = [];
  globalThis.fetch = async (input) => {
    seen.push(new URL(String(input)));
    return answer();
  };
  try {
    return { result: await run(), seen };
  } finally {
    globalThis.fetch = real;
  }
}
const said = (restriksjonerBeskrivelse: string) => {
  const f = structuredClone((JSON.parse(saved) as { features: NorwegianRestriction[] }).features[0]);
  return closedFromNorway({ ...f, properties: { ...f.properties, restriksjonerBeskrivelse } })!;
};

test('a bird reserve: when, the rule, its fact sheet and outline; bans on aircraft left out', async () => {
  const { result, seen } = await answering(
    () => new Response(saved),
    () => new NorwayRestrictions().inBox({ box }),
  );
  assert.equal(seen[0].searchParams.get('geometry'), '9.14,62.02,9.32,62.18');
  const [a] = result.areas;
  assert.equal(a.id, 'norway-closed:VR00001782');
  assert.equal(a.name, 'Fokstumyra');
  assert.deepEqual(a.seasons, [{ from: [5, 1], to: [8, 1] }]);
  assert.match(a.rule!, /^Ferdsel til fots etter oppmerket sti .*ferdselsforbud$/);
  assert.equal(a.url, 'https://faktaark.naturbase.no/?id=VR00001782');
  assert.ok(a.shape[0][0].length > 100);
});

test('two seasons, and no rule but the dates', () => {
  const a = said('Ferdselsforbud (1.5-30.6), Ferdselsforbud (10.8-20.9), Landingsforbud (1.5-30.6)');
  assert.deepEqual(a.seasons, [
    { from: [5, 1], to: [6, 30] },
    { from: [8, 10], to: [9, 20] },
  ]);
  assert.equal(a.rule, undefined);
  assert.equal(
    said('Ferdselsforbud (15.4-15.7): Unntak: merka sti,  Lavflyving forbudt (< 300 m) (1.1-31.12)').rule,
    'Unntak: merka sti',
  );
});

test('a failure told with status 200, and one with its own', async () => {
  for (const answer of [() => Response.json({ error: { code: 500 } }), () => new Response('', { status: 503 })])
    await assert.rejects(
      answering(answer, () => new NorwayRestrictions().inBox({ box })),
      /miljodirektoratet/,
    );
});
