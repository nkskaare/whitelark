import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hoursFromTawes, stationsFromTawes, type TawesData, type TawesMetadata } from '../../src/austria/tawes';
import { hoursFromTirol, stationsFromTirol, type TirolOgd } from '../../src/austria/lwdtirol';

const load = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8'));
const AUSTRIA = { south: 46.3, west: 9.5, north: 49.1, east: 17.2 };

test('TAWES stations: active ones in the box, names as written, elements from what they reported', () => {
  const st = stationsFromTawes(load<TawesMetadata>('tawes-metadata.json'), AUSTRIA, load<TawesData>('tawes-data.json'));
  assert.deepEqual(
    st.map((s) => s.id).sort(),
    ['TAWES:11001', 'TAWES:11004', 'TAWES:11126'],
    'Hirschenkogel is inactive',
  );
  const pk = st.find((s) => s.id === 'TAWES:11126')!;
  assert.equal(pk.name, 'Patscherkofel');
  assert.ok(pk.elevation > 2200);
  assert.ok(pk.elements.includes('windGust') && !pk.elements.includes('snowDepth'), 'a summit without a snow sensor');
  assert.equal(
    stationsFromTawes(load<TawesMetadata>('tawes-metadata.json'), { south: 60, west: 5, north: 70, east: 30 }).length,
    0,
  );
});

test('TAWES hours: six 10-minute periods ending in the hour; means, the highest gust, precipitation only when whole', () => {
  const h = hoursFromTawes(load<TawesData>('tawes-data.json'));
  const pk = h['TAWES:11126'];
  assert.deepEqual(
    pk.map((x) => x.time.slice(11, 16)),
    ['11:00', '12:00', '13:00', '14:00'],
  );
  const noon = pk[1].values;
  assert.equal(noon.temperature, -2.7);
  assert.equal(noon.windSpeed, 26.7);
  assert.equal(noon.windGust, 33.8);
  assert.equal(noon.humidity, 96);
  assert.equal(noon.precipitation, 0);
  assert.ok(Math.abs(noon.windDirection! - 165) <= 1);
  assert.equal(pk[0].values.precipitation, undefined, '10:30–11:00: four periods, no sum');
  assert.equal(pk[3].values.precipitation, undefined, '13:10–13:20: two periods, no sum');
  const span = hoursFromTawes(
    load<TawesData>('tawes-data.json'),
    Date.parse('2026-12-18T12:00Z'),
    Date.parse('2026-12-18T12:00Z'),
  );
  assert.deepEqual(
    span['TAWES:11126'].map((x) => x.time),
    ['2026-12-18T12:00:00.000Z'],
  );
});

test('LWD Tirol: ids from the station number (pairs share a plot), wind from km/h, the nearest hour', () => {
  const doc = load<TirolOgd>('tirol-ogd.json');
  const st = stationsFromTirol(doc, AUSTRIA);
  assert.deepEqual(
    st.map((s) => s.id).sort(),
    ['LWDT:ISEE1', 'LWDT:ISEE2', 'LWDT:praegraten'],
    'Villfurtalm reports nothing: left out',
  );
  assert.ok(st.find((s) => s.id === 'LWDT:ISEE1')!.elements.includes('windSpeed'));
  assert.ok(st.find((s) => s.id === 'LWDT:ISEE2')!.elements.includes('snowDepth'));
  const h = hoursFromTirol(doc);
  assert.deepEqual(
    h['LWDT:ISEE1'],
    [{ time: '2026-12-18T12:00:00.000Z', values: h['LWDT:ISEE1'][0].values }],
    '13:20+01:00 → 12:00 UTC',
  );
  assert.equal(h['LWDT:ISEE1'][0].values.windSpeed, 10.3, '37.193 km/h');
  assert.equal(h['LWDT:ISEE2'][0].values.snowDepth, 133);
  assert.equal(h['LWDT:ISEE2'][0].time, '2026-12-18T13:00:00.000Z');
  assert.deepEqual(Object.keys(hoursFromTirol(doc, Date.parse('2026-12-18T13:00Z'))).sort(), [
    'LWDT:ISEE2',
    'LWDT:praegraten',
  ]);
});
