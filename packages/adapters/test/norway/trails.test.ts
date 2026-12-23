// Norway's trails and ski tracks: pieces from saved real answers (Geonorge WFS, 2026-12-23; Spiterstulen, Nordmarka,
// Gol, Hemsedal and Rondane, each line cut to three points).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NorwayTrails, piecesFromGml, routesFromPieces, type TrailKind } from '../../src/norway/trails';

const saved = (f: string) => readFileSync(new URL(`../fixtures/norway-${f}.xml`, import.meta.url), 'utf8');
const foot = saved('foot-trails'),
  ski = saved('ski-tracks');
const routes = (kind: TrailKind, xml: string) => routesFromPieces(kind, piecesFromGml(kind, xml));

async function asking<T>(answer: () => Response, run: () => Promise<T>) {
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

test('pieces go together by route number, and a piece with two routes is in both', () => {
  const all = routes('foot', foot),
    jot85 = all.find((r) => r.credit.sourceId === 'n:jot85')!,
    valley = all.find((r) => r.credit.sourceId === 's:f_20170606:bøverdalen')!;
  assert.equal(jot85.name, 'Elvesæter-Juvasshytta');
  assert.equal(jot85.lines.length, 2);
  assert.equal(valley.lines.length, 2);
  assert.ok(jot85.lines.some((l) => valley.lines.includes(l)));
  assert.equal(jot85.partial, true);
  assert.deepEqual(jot85.meta, { activities: ['hike'], marked: true });
  assert.equal(jot85.credit.author, 'DNT Oslo og omegn');
  assert.ok(
    jot85.lines[0].every((p) => p.lat > 61 && p.lat < 62 && p.lon > 8 && p.lon < 9),
    'latitude first',
  );
});

test('a number that many use needs its keeper; an area’s letters are no number', () => {
  const all = routes('foot', foot);
  const ones = all.filter((r) => r.credit.sourceId?.startsWith('k:1:'));
  assert.deepEqual(ones.map((r) => r.name).sort(), ['Nerebekken', 'Storefjell Syningen']);
  assert.equal(ones.find((r) => r.name === 'Storefjell Syningen')!.meta.grade?.value, 'Green');
  const alone = all.filter((r) => r.credit.sourceId?.startsWith('p:'));
  assert.equal(alone.length, 2);
  for (const r of alone) assert.deepEqual([r.name, r.partial, r.lines.length], [undefined, undefined, 1]);
});

test('ski tracks: groomed or not, and a route without a name goes by its number', () => {
  const all = routes('ski', ski),
    ron = all.find((r) => r.credit.sourceId === 'n:ron18v')!;
  assert.deepEqual([ron.name, ron.lines.length, ron.meta.groomed, ron.meta.marked], ['ron18v', 2, false, true]);
  const d10 = all.find((r) => r.name === 'Torsetløypa')!;
  assert.deepEqual([d10.meta.groomed, d10.meta.marked, d10.meta.activities], [true, false, ['ski-track']]);
});

test('cycle routes: letters for a number go with the name, and off the road is mountain biking', () => {
  const all = routes('bike', saved('cycling'));
  const round = all.find((r) => r.name === 'Vannen rund')!;
  assert.deepEqual([round.credit.sourceId, round.lines.length, round.partial], ['s:s:vannen rund', 2, true]);
  assert.deepEqual([round.meta.activities, round.meta.grade?.value], [['bike'], 'Green']);
  assert.deepEqual(all.find((r) => r.name === 'Tottenskogen')!.meta.activities, ['mtb']);
});

test('byId: a number that says little is asked for with its name', async () => {
  const { result, seen } = await asking(
    () => new Response(saved('cycling')),
    () => new NorwayTrails('bike').byId({ id: 's:s:vannen rund' }),
  );
  assert.deepEqual([result?.name, result?.lines.length, result?.partial], ['Vannen rund', 2, undefined]);
  assert.match(seen[0].searchParams.get('filter')!, /<fes:And>.*rutenummer.*>s<.*rutenavn.*>vannen rund</);
});

test('inBox: latitude before longitude; an error answer is an error', async () => {
  const box = { south: 61.5, west: 8.2, north: 61.6, east: 8.4 },
    s = new NorwayTrails('ski');
  const { result, seen } = await asking(
    () => new Response(ski),
    () => s.inBox({ box }),
  );
  assert.equal(result.length, 3);
  assert.equal(seen[0].searchParams.get('bbox'), '61.500000,8.200000,61.600000,8.400000,urn:ogc:def:crs:EPSG::4258');
  assert.equal(seen[0].searchParams.get('typeNames'), 'app:Skiløype');
  await assert.rejects(
    asking(
      () => new Response('<ows:ExceptionReport version="2.0.0"/>'),
      () => s.inBox({ box }),
    ),
  );
});

test('byId: the whole route, not partial; ids that are not ours ask nothing', async () => {
  const s = new NorwayTrails('foot');
  const { result, seen } = await asking(
    () => new Response(foot),
    () => s.byId({ id: 'k:1:gol kommune' }),
  );
  assert.deepEqual([result?.name, result?.partial], ['Storefjell Syningen', undefined]);
  assert.match(seen[0].searchParams.get('filter')!, /rutenummer<.*<fes:Literal>1<\/fes:Literal>/);
  const odd = await asking(
    () => new Response(foot),
    () => s.byId({ id: 'n:a<b&c' }),
  );
  assert.match(odd.seen[0].searchParams.get('filter')!, /a&lt;b&amp;c/);
  const none = await asking(
    () => new Response(foot),
    () => s.byId({ id: 'ski:{abc}' }),
  );
  assert.deepEqual([none.result, none.seen.length], [undefined, 0]);
});
