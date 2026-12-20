import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EawsAdapter, mergeBulletins } from '../../src/europe/eaws';
import { forecastsFromCaaml, regionsFromEaws, type CaamlDocument, type EawsRegions } from '../../src/common/caaml';

const text = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const load = <T>(f: string): T => JSON.parse(text(f));
const salzburg = load<CaamlDocument>('eaws-AT-05.json');
const tirol = load<CaamlDocument>('eaws-AT-07.json');
const southTyrol = load<CaamlDocument>('eaws-IT-32-BZ.json');

test("the Euregio lists each other's bulletins: each comes once", () => {
  const merged = mergeBulletins([tirol, southTyrol]);
  assert.equal(merged.length, 2, "the shared bulletin once, and South Tyrol's own");
  const ids = forecastsFromCaaml({ bulletins: merged }, '2026-12-18T12:00:00Z', 'eaws-at').map((f) => f.regionId);
  assert.equal(ids.length, new Set(ids).size, 'one forecast per region');
  assert.ok(ids.includes('AT-07-27') && ids.includes('IT-32-BZ-09'), 'Tirol and South Tyrol in one bulletin');
});

test('Austrian bulletins: the headline as summary, highest rating, problems as ours', () => {
  const fc = forecastsFromCaaml(salzburg, '2026-12-18T12:00:00Z', 'eaws-at');
  assert.equal(fc.length, 20, 'one per region of the two bulletins');
  const goldberg = fc.find((f) => f.regionName === 'Goldberg Group North')!;
  assert.equal(goldberg.regionId, 'AT-05-09');
  assert.equal(goldberg.source, 'eaws-at');
  assert.equal(goldberg.dangerLevel, 3);
  assert.match(goldberg.summary, /^A southerly foehn wind/);
  assert.equal(goldberg.validTo, '2026-12-18T16:00:00+00:00');
  assert.ok(goldberg.problems.length > 0 && goldberg.problems.every((p) => p.aspects.length > 0));
});

test('a day split in two (earlier, later) lists its problems once, the danger at its highest', () => {
  const split = southTyrol.bulletins.find((b) => b.dangerRatings?.some((r) => r.validTimePeriod === 'later'))!;
  const [f] = forecastsFromCaaml({ bulletins: [split] }, '2026-12-18T12:00:00Z', 'eaws-at');
  assert.equal(split.avalancheProblems?.length, 4, 'two problems, each twice');
  assert.deepEqual(
    f.problems.map((p) => p.type),
    ['wind-slab', 'persistent-slab'],
  );
  assert.equal(f.dangerLevel, 3, 'considerable later in the day');
});

test('regions: shapes matched to the bulletins, the rest left out', () => {
  const names = new Map(salzburg.bulletins.flatMap((b) => b.regions.map((r) => [r.regionID, r.name] as const)));
  const regs = regionsFromEaws(load<EawsRegions>('eaws-AT-05-regions.json'), names, {
    south: -90,
    west: -180,
    north: 90,
    east: 180,
  });
  assert.deepEqual(
    regs.map((r) => r.id),
    ['AT-05-02', 'AT-05-03', 'AT-05-04'],
    'AT-05-01 has no bulletin here',
  );
  const [lon, lat] = regs[0].polygon[0];
  assert.ok(lon > 12 && lon < 14 && lat > 47 && lat < 48, 'lon, lat in Salzburg');
});

test('the adapter: a file not yet published (404) is skipped, a failing service leaves the others', async () => {
  const real = globalThis.fetch;
  const files: Record<string, string> = { 'AT-05': text('eaws-AT-05.json'), 'AT-07': text('eaws-AT-07.json') };
  globalThis.fetch = (async (url: string) => {
    const m = String(url).match(/eaws_bulletins\/(\d{4}-\d\d-\d\d)\/\1-(.+)\.json$/);
    if (m && m[1] === '2026-12-18' && files[m[2]]) return new Response(files[m[2]]);
    if (m && m[2] === 'AT-02') return new Response('down', { status: 503 });
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  try {
    const a = new EawsAdapter(['AT-02', 'AT-05', 'AT-07']);
    const now = new Date('2026-12-18T12:00:00Z');
    const fc = await a.forecasts(['AT-05-09', 'AT-07-27', 'AT-02-01'], now, new Date(now.getTime() + 2 * 86400e3));
    assert.deepEqual(fc.map((f) => f.regionId).sort(), ['AT-05-09', 'AT-07-27']);
    const none = new EawsAdapter(['AT-02']);
    await assert.rejects(() => none.forecasts(['AT-02-01'], now, now), /503|down/, 'nothing at all is an error');
  } finally {
    globalThis.fetch = real;
  }
});

test('each member is a part: a region belongs to the longest member id it starts with', () => {
  const a = new EawsAdapter(['AT-07', 'IT-32-BZ', 'IT-32-TN', 'IT-32']);
  assert.equal(a.partOf('AT-07-27'), 'AT-07');
  assert.equal(a.partOf('IT-32-BZ-09'), 'IT-32-BZ');
  assert.equal(a.partOf('IT-32-TN-02'), 'IT-32-TN');
  assert.equal(a.partOf('IT-32-05'), 'IT-32');
  assert.equal(a.partOf('AT-070-1'), 'eaws-at', 'not a member: the source itself');
  assert.equal(new EawsAdapter(['FR'], 'eaws-fr').partOf('FR-01'), 'FR');
});
