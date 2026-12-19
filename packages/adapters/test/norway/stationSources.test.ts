// Statens vegvesen: the sample files Statens vegvesen publishes with its DATEX 3.1 specifications
// (git.vegvesen.no, DATEX2/datex2-spesifications, 3.1/samples/weather). NVE: responses in HydAPI's documented shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hoursFromMeasurements, stationsFromSiteTable } from '../../src/norway/vegvesen';
import { hoursFromNve, parameterIds, stationsFromNve } from '../../src/norway/hydapi';

const fixture = (f: string) => readFileSync(new URL(`../fixtures/${f}`, import.meta.url), 'utf8');
const NORWAY = { south: 57.9, west: 4.5, north: 71.3, east: 31.3 };

test('Vegvesen site table: id, name, position, sensors', () => {
  const s = stationsFromSiteTable(fixture('vegvesen-weatherStations.xml'), NORWAY);
  assert.equal(s.length, 1);
  assert.equal(s[0].id, 'SVV:1629006');
  assert.equal(s[0].name, 'Fv 714 Våvatnet');
  assert.deepEqual(s[0].position, { lat: 63.309277, lon: 9.568446 });
  assert.deepEqual([...s[0].elements].sort(), [
    'humidity',
    'precipitation',
    'temperature',
    'windDirection',
    'windGust',
    'windSpeed',
  ]);
  assert.equal(
    stationsFromSiteTable(fixture('vegvesen-weatherStations.xml'), { south: 58, west: 5, north: 60, east: 6 }).length,
    0,
  );
});

test('Vegvesen measurements: values for the hour ending after the measurement', () => {
  const h = hoursFromMeasurements(fixture('vegvesen-weatherData.xml'));
  assert.deepEqual(Object.keys(h), ['SVV:1629006']);
  const [hour] = h['SVV:1629006'];
  assert.equal(hour.time, '2025-09-09T10:00:00.000Z'); // measured 11:50 local (09:50Z)
  assert.equal(hour.values.temperature, 16.7);
  assert.equal(hour.values.humidity, 56.5);
  assert.equal(hour.values.windSpeed, 0);
  assert.equal(hour.values.windGust, 0);
  assert.equal(hour.values.precipitation, 0);
});

const PARAMS = [
  { parameter: 1000, parameterNameEng: 'Stage', unit: 'm' },
  { parameter: 2002, parameterNameEng: 'Snow depth', unit: 'cm' },
  { parameter: 2003, parameterNameEng: 'Snow water equivalent', unit: 'mm' },
  { parameter: 17, parameterNameEng: 'Air temperature', unit: '°C' },
];

test('NVE: parameters by name, stations that measure snow hourly', () => {
  const ids = parameterIds(PARAMS);
  assert.deepEqual(ids, { snowDepth: 2002, snowWater: 2003, temperature: 17 });
  const s = stationsFromNve(
    [
      {
        stationId: '2.32.0',
        stationName: 'Atnasjø',
        latitude: 61.85,
        longitude: 10.22,
        masl: 749,
        owner: 'NVE',
        stationStatusName: 'Aktiv',
        seriesList: [
          { parameter: 2002, resolutionList: [{ resTime: 60 }] },
          { parameter: 17, resolutionList: [{ resTime: 60 }, { resTime: 1440 }] },
        ],
      },
      {
        stationId: '6.10.0',
        stationName: 'River only',
        latitude: 61,
        longitude: 9,
        stationStatusName: 'Aktiv',
        seriesList: [{ parameter: 1000, resolutionList: [{ resTime: 60 }] }],
      },
      {
        stationId: '7.1.0',
        stationName: 'Closed',
        latitude: 61,
        longitude: 9,
        stationStatusName: 'Nedlagt',
        seriesList: [{ parameter: 2002, resolutionList: [{ resTime: 60 }] }],
      },
    ],
    ids,
    NORWAY,
  );
  assert.deepEqual(
    s.map((x) => [x.id, x.elevation, [...x.elements].sort()]),
    [['NVE:2.32.0', 749, ['snowDepth', 'temperature']]],
  );
});

test('NVE: hourly values, computed ones left out, metres into cm', () => {
  const h = hoursFromNve(
    [
      {
        stationId: '2.32.0',
        parameter: 2002,
        unit: 'm',
        observations: [
          { time: '2026-12-09T10:00:00Z', value: 0.84, correction: 0 },
          { time: '2026-12-09T11:00:00Z', value: 0.85, correction: 14 },
        ],
      },
      {
        stationId: '2.32.0',
        parameter: 17,
        unit: '°C',
        observations: [{ time: '2026-12-09T10:00:00Z', value: -7.5, correction: 0 }],
      },
    ],
    parameterIds(PARAMS),
  );
  assert.deepEqual(h, {
    'NVE:2.32.0': [{ time: '2026-12-09T10:00:00.000Z', values: { snowDepth: 84, temperature: -7.5 } }],
  });
});
