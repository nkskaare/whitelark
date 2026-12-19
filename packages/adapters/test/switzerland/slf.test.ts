import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  band,
  forecastsFromCaaml,
  regionsFromEaws,
  type CaamlDocument,
  type EawsRegions,
} from '../../src/common/caaml';

const load = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8'));
const doc = load<CaamlDocument>('slf-bulletin.json');
const geo = load<EawsRegions>('eaws-ch-regions.json');
const SWITZERLAND = { south: 45.8, west: 5.9, north: 47.9, east: 10.6 };

test('SLF bulletin: one forecast per region, the highest danger rating, problems as ours', () => {
  const fc = forecastsFromCaaml(doc, '2026-12-10T20:00:00Z', 'slf');
  assert.equal(fc.length, 3);
  const davos = fc.find((f) => f.regionName === 'Davos')!;
  assert.equal(davos.regionId, 'CH-5123');
  assert.equal(davos.dangerLevel, 4);
  assert.equal(davos.source, 'slf');
  assert.equal(davos.validFrom, '2026-12-10T16:00:00Z');
  assert.deepEqual(
    davos.problems.map((p) => p.type),
    ['new-snow', 'persistent-slab'],
  );
  assert.deepEqual(davos.problems[0].elevation, { kind: 'above', m: 1800 });
  assert.equal(davos.problems[0].aspects.length, 8);
  assert.ok(davos.summary.length > 50 && !davos.summary.includes('<br'), 'plain text');
  const low = fc.find((f) => f.dangerLevel === 1);
  assert.ok(low, 'a region at level 1 (low)');
  const wet = fc.flatMap((f) => f.problems).find((p) => p.type === 'wet-snow');
  assert.ok(wet && wet.label === 'Wet snow');
});

test('CAAML height bounds: numbers become bands, words (treeline) mean no bound', () => {
  assert.deepEqual(band({ lowerBound: '2200' }), { kind: 'above', m: 2200 });
  assert.deepEqual(band({ upperBound: '1800' }), { kind: 'below', m: 1800 });
  assert.deepEqual(band({ lowerBound: '1600', upperBound: '2400' }), { kind: 'between', lower: 1600, upper: 2400 });
  assert.deepEqual(band({ lowerBound: 'treeline' }), { kind: 'all' });
  assert.deepEqual(band(undefined), { kind: 'all' });
});

test('EAWS regions: shapes for the regions with a bulletin, named from it', () => {
  const names = new Map(doc.bulletins.flatMap((b) => b.regions.map((r) => [r.regionID, r.name] as const)));
  const regs = regionsFromEaws(geo, names, SWITZERLAND, new Date('2026-12-10'));
  assert.equal(regs.length, 3, 'CH-1111 has no bulletin in the fixture: left out');
  const davos = regs.find((r) => r.id === 'CH-5123')!;
  assert.equal(davos.name, 'Davos');
  const [lon, lat] = davos.polygon[0];
  assert.ok(lon > 9 && lon < 10.5 && lat > 46.5 && lat < 47, 'lon, lat order');
  assert.equal(regionsFromEaws(geo, names, { south: 60, west: 5, north: 70, east: 30 }).length, 0, 'outside the box');
});
