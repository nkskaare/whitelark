import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  hoursFromImis,
  stationsFromImis,
  type ImisMeasurement,
  type ImisPrecipitation,
  type ImisStation,
} from '../../src/switzerland/imis';

const load = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf-8'));
const SWITZERLAND = { south: 45.8, west: 5.9, north: 47.9, east: 10.6 };
const stations = load<ImisStation[]>('imis-stations.json');
const rows = load<ImisMeasurement[]>('imis-measurements.json');
const precip = load<ImisPrecipitation[]>('imis-precipitation.json');

test('IMIS stations: snow stations measure snow depth, wind stations say so in the name', () => {
  const st = stationsFromImis(stations, SWITZERLAND, new Set(precip.map((p) => p.station_code)));
  const dav = st.find((s) => s.id === 'IMIS:DAV2')!;
  assert.equal(dav.name, 'Bärentälli (SLF snow station)');
  assert.equal(dav.elevation, 2558);
  assert.deepEqual(dav.owners, ['SLF']);
  assert.ok(dav.elements.includes('snowDepth') && dav.elements.includes('precipitation'));
  const wind = st.find((s) => s.id === 'IMIS:VSC1')!;
  assert.ok(wind.name.endsWith('(SLF wind station)'));
  assert.ok(!wind.elements.includes('snowDepth') && wind.elements.includes('windGust'));
  // Liechtenstein's two are in the list, outside Switzerland's box.
  assert.ok(stations.some((s) => s.country_code === 'LI'));
  assert.equal(stationsFromImis(stations, { south: 60, west: 5, north: 70, east: 30 }).length, 0);
});

test('IMIS hours: two half-hours make an hour, snow depth on the hour, six 10-minute periods of precipitation', () => {
  const h = hoursFromImis(rows, precip);
  const noon = h['IMIS:DAV2'].find((x) => x.time === '2026-12-11T12:00:00.000Z')!;
  // 11:30 and 12:00 rows: −7.13 and −7.15 °C, wind 4.615 and 4.099 m/s from 230.5° and 226°, gusts 10.64 and 10.19.
  assert.equal(noon.values.temperature, -7.1);
  assert.equal(noon.values.humidity, 100);
  assert.equal(noon.values.windSpeed, 4.4);
  assert.equal(noon.values.windGust, 10.6);
  assert.equal(noon.values.windDirection, 228);
  assert.equal(noon.values.snowDepth, 65);
  assert.equal(noon.values.precipitation, 0);
  // A wind station: no snow depth, no precipitation.
  const first = h['IMIS:VSC1'][0];
  assert.equal(first.time, '2026-12-10T16:00:00.000Z');
  assert.equal(first.values.snowDepth, undefined);
  assert.equal(first.values.precipitation, undefined);
  assert.equal(first.values.windDirection, 313);
  // Every hour on the hour, oldest first.
  for (const list of Object.values(h)) {
    assert.ok(list.every((x) => x.time.endsWith(':00:00.000Z')));
    assert.ok(list.every((x, i) => i === 0 || x.time > list[i - 1].time));
  }
});

test('IMIS hours: only inside the span', () => {
  const from = Date.parse('2026-12-11T10:00:00Z'),
    to = Date.parse('2026-12-11T12:00:00Z');
  const h = hoursFromImis(rows, precip, from, to);
  assert.deepEqual(
    h['IMIS:DAV2'].map((x) => x.time),
    ['2026-12-11T10:00:00.000Z', '2026-12-11T11:00:00.000Z', '2026-12-11T12:00:00.000Z'],
  );
});
