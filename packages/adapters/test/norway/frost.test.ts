// Frost's observations into hourly station values. The responses here follow Frost's documented format; replace them
// with trimmed real responses once a client id is set (docs/PLAN-stations.md, step 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frostValue, hoursFromObservations, stationsFrom, tidyName } from '../../src/norway/frost';

test('special values: light and variable wind, no snow, no precipitation, unmeasurable snow', () => {
  assert.equal(frostValue('windDirection', -3), undefined);
  assert.equal(frostValue('windDirection', 360), 0);
  assert.equal(frostValue('snowDepth', -1), 0);
  assert.equal(frostValue('snowDepth', -3), undefined);
  assert.equal(frostValue('precipitation', -1), 0);
  assert.equal(frostValue('temperature', -12.4), -12.4);
});

test('hourly values: on the hour only, hourly series before 10-minute ones, doubtful quality left out', () => {
  const h = hoursFromObservations([
    {
      sourceId: 'SN25830:0',
      referenceTime: '2026-12-09T12:00:00.000Z',
      observations: [
        { elementId: 'wind_speed', value: 9.1, timeResolution: 'PT10M', timeSeriesId: 0, qualityCode: 2 },
        { elementId: 'wind_speed', value: 8.4, timeResolution: 'PT1H', timeSeriesId: 0, qualityCode: 2 },
        { elementId: 'air_temperature', value: -7.9, timeResolution: 'PT1H', qualityCode: 6 },
        { elementId: 'max(wind_speed_of_gust PT1H)', value: 15.2, timeResolution: 'PT1H' },
        { elementId: 'surface_snow_thickness', value: 84, timeResolution: 'PT1H' },
      ],
    },
    {
      sourceId: 'SN25830:0',
      referenceTime: '2026-12-09T12:10:00.000Z',
      observations: [{ elementId: 'wind_speed', value: 12, timeResolution: 'PT10M' }],
    },
    {
      sourceId: 'SN25830:0',
      referenceTime: '2026-12-09T11:00:00.000Z',
      observations: [{ elementId: 'sum(precipitation_amount PT1H)', value: -1, timeResolution: 'PT1H' }],
    },
  ]);
  assert.deepEqual(h, {
    SN25830: [
      { time: '2026-12-09T11:00:00.000Z', values: { precipitation: 0 } },
      { time: '2026-12-09T12:00:00.000Z', values: { windSpeed: 8.4, windGust: 15.2, snowDepth: 84 } },
    ],
  });
});

test('stations: only those measuring something we show, names and owners tidied, wind exposure', () => {
  const s = stationsFrom(
    [
      {
        id: 'SN25830',
        shortName: 'FINSEVATN',
        masl: 1210,
        stationHolders: ['MET.NO', 'STATENS VEGVESEN'],
        geometry: { coordinates: [7.527, 60.6] },
      },
      { id: 'SN1', name: 'ONLY PRESSURE', geometry: { coordinates: [8, 61] } },
    ],
    [
      { sourceId: 'SN25830:0', elementId: 'air_temperature', exposureCategory: '2' },
      { sourceId: 'SN25830:0', elementId: 'wind_speed', exposureCategory: '1' },
      { sourceId: 'SN1:0', elementId: 'air_pressure_at_sea_level' },
    ],
  );
  assert.equal(s.length, 1);
  assert.deepEqual(
    { ...s[0], elements: [...s[0].elements].sort() },
    {
      id: 'SN25830',
      name: 'Finsevatn',
      position: { lat: 60.6, lon: 7.527 },
      elevation: 1210,
      owners: ['MET Norway', 'Statens vegvesen'],
      elements: ['temperature', 'windSpeed'],
      exposure: 'good',
      source: 'MET Norway (Frost)',
    },
  );
  assert.equal(tidyName('BEITOSTØLEN - VALDRESFLYA'), 'Beitostølen - Valdresflya');
});
