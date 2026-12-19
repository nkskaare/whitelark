// SMHI: saved real responses (opendata-download-metobs.smhi.se, 2026-12-10), trimmed to a few stations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  fromStationData,
  hoursFromSmhi,
  stationsFromSmhi,
  type SmhiData,
  type SmhiStationList,
} from '../../src/sweden/smhi';

const json = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8'));
const SWEDEN = { south: 55.3, west: 10.9, north: 69.1, east: 24.2 };

test('stations: active ones in the box, the elements of every list they are in', () => {
  const s = stationsFromSmhi(
    [json<SmhiStationList>('smhi-parameter-1.json'), json<SmhiStationList>('smhi-parameter-4.json')],
    SWEDEN,
  );
  assert.equal(s.length, 4, 'the inactive station is left out');
  const abisko = s.find((x) => x.id === 'SMHI:188790')!;
  assert.equal(abisko.name, 'Abisko Aut');
  assert.deepEqual(abisko.position, { lat: 68.3538, lon: 18.8164 });
  assert.equal(Math.round(abisko.elevation), 392);
  assert.deepEqual(abisko.elements.sort(), ['temperature', 'windSpeed']);
  assert.deepEqual(abisko.owners, ['Polarforskningssekretariatet']);
  assert.equal(
    stationsFromSmhi([json<SmhiStationList>('smhi-parameter-1.json')], {
      south: 55,
      west: 11,
      north: 66,
      east: 24,
    }).some((x) => x.id === 'SMHI:188790'),
    false,
  );
});

test('latest hour: values per station and hour, in our units', () => {
  const h = hoursFromSmhi([json<SmhiData>('smhi-latest-1.json'), json<SmhiData>('smhi-latest-4.json')]);
  assert.deepEqual(h['SMHI:188790'], [
    { time: '2026-12-10T17:00:00.000Z', values: { temperature: -6.7, windSpeed: 9.8 } },
  ]);
  assert.equal(Object.keys(h).length, 4);
  assert.deepEqual(Object.keys(hoursFromSmhi([json<SmhiData>('smhi-latest-1.json')], new Set(['SMHI:188790']))), [
    'SMHI:188790',
  ]);
  assert.deepEqual(hoursFromSmhi([json<SmhiData>('smhi-latest-1.json')], undefined, 0, 1e12), {}, 'outside the span');
});

test("snow depth: one station's day, metres to cm", () => {
  const h = hoursFromSmhi([fromStationData(json('smhi-snow-188790.json'), '188790')]);
  assert.deepEqual(h['SMHI:188790'], [{ time: '2026-12-10T06:00:00.000Z', values: { snowDepth: 13 } }]);
});

test('untrusted values are left out', () => {
  const d: SmhiData = {
    parameter: { key: '1' },
    station: [
      {
        key: '1',
        value: [
          { date: 0, value: '5', quality: 'R' },
          { date: 3600e3, value: '6', quality: 'Y' },
        ],
      },
    ],
  };
  assert.deepEqual(hoursFromSmhi([d])['SMHI:1'], [{ time: '1970-01-01T01:00:00.000Z', values: { temperature: 6 } }]);
});
