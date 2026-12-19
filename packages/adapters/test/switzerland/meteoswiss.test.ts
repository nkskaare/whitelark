import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hoursFromMeteoSwiss, isoTime, stationsFromMeteoSwiss } from '../../src/switzerland/meteoswiss';

// The station files are Latin-1, as MeteoSwiss serves them.
const load = (f: string, enc = 'utf-8') =>
  new TextDecoder(enc).decode(readFileSync(new URL(`../fixtures/${f}`, import.meta.url)));
const SWITZERLAND = { south: 45.8, west: 5.9, north: 47.9, east: 10.6 };

test('SwissMetNet stations: position, height, owners and what each measures now', () => {
  const st = stationsFromMeteoSwiss(
    load('meteoswiss-stations.csv', 'latin1'),
    load('meteoswiss-inventory.csv', 'latin1'),
    SWITZERLAND,
  );
  assert.equal(st.length, 3);
  const jun = st.find((s) => s.id === 'MCH:JUN')!;
  assert.equal(jun.name, 'Jungfraujoch');
  assert.equal(jun.elevation, 3571);
  assert.ok(jun.position.lat > 46.5 && jun.position.lat < 46.6 && jun.position.lon > 7.9 && jun.position.lon < 8.0);
  assert.ok(!jun.elements.includes('snowDepth'));
  const abo = st.find((s) => s.id === 'MCH:ABO')!;
  assert.deepEqual(abo.owners, ['MeteoSwiss', 'SLF']);
  assert.ok(abo.elements.includes('snowDepth') && abo.elements.includes('windGust'));
  assert.ok(abo.url?.startsWith('https://www.meteoswiss.admin.ch/'));
  assert.equal(
    stationsFromMeteoSwiss(load('meteoswiss-stations.csv', 'latin1'), load('meteoswiss-inventory.csv', 'latin1'), {
      south: 60,
      west: 5,
      north: 70,
      east: 30,
    }).length,
    0,
  );
});

test('SwissMetNet hours: UTC times, our elements and units, empty cells left out', () => {
  assert.equal(isoTime('10.12.2026 19:00'), '2026-12-10T19:00:00.000Z');
  assert.equal(isoTime('2026-12-10'), undefined);
  const hs = hoursFromMeteoSwiss(load('meteoswiss-abo-h-now.csv'));
  assert.equal(hs.length, 20);
  const last = hs.at(-1)!;
  assert.equal(last.time, '2026-12-10T19:00:00.000Z');
  assert.deepEqual(last.values, {
    temperature: 3.8,
    windSpeed: 5,
    windDirection: 202,
    windGust: 11.9,
    precipitation: 2.6,
    humidity: 82.5,
    snowDepth: 0,
  });
  assert.equal(
    hoursFromMeteoSwiss(load('meteoswiss-abo-h-now.csv'), Date.parse('2026-12-10T18:30:00Z')).length,
    1,
    'span',
  );
});
