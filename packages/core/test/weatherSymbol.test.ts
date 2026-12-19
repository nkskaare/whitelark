import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weatherSymbol, weatherSymbolText } from '../src/weatherSymbol';

test('cloud cover in four steps', () => {
  assert.equal(weatherSymbol({ cloudCover: 5 }).sky, 'clear');
  assert.equal(weatherSymbol({ cloudCover: 30 }).sky, 'fair');
  assert.equal(weatherSymbol({ cloudCover: 60 }).sky, 'partly');
  assert.equal(weatherSymbol({ cloudCover: 90 }).sky, 'cloudy');
  assert.equal(weatherSymbol({}).sky, 'clear', 'no data: clear, no precipitation');
});

test('snow, sleet and rain from snowfall, else from temperature', () => {
  // 1 mm of water as snow is 0.7 cm.
  assert.equal(weatherSymbol({ precipitationMm: 1, snowfallCm: 0.7 }).precip?.kind, 'snow');
  assert.equal(weatherSymbol({ precipitationMm: 1, snowfallCm: 0.35 }).precip?.kind, 'sleet');
  assert.equal(weatherSymbol({ precipitationMm: 1, snowfallCm: 0 }).precip?.kind, 'rain');
  assert.equal(weatherSymbol({ precipitationMm: 1, temperature: -3 }).precip?.kind, 'snow');
  assert.equal(weatherSymbol({ precipitationMm: 1, temperature: 1.5 }).precip?.kind, 'sleet');
  assert.equal(weatherSymbol({ precipitationMm: 1, temperature: 6 }).precip?.kind, 'rain');
  assert.equal(weatherSymbol({ precipitationMm: 0.05, temperature: -3 }).precip, undefined, 'a trace is dry');
});

test('amounts, fog and night', () => {
  assert.equal(weatherSymbol({ precipitationMm: 0.2 }).precip?.amount, 'light');
  assert.equal(weatherSymbol({ precipitationMm: 1 }).precip?.amount, 'moderate');
  assert.equal(weatherSymbol({ precipitationMm: 4 }).precip?.amount, 'heavy');
  assert.equal(weatherSymbol({ inCloud: true }).fog, true);
  assert.equal(weatherSymbol({ sunAltitude: -5 }).night, true);
  assert.equal(weatherSymbol({ sunAltitude: 10 }).night, false);
});

test('in words', () => {
  assert.equal(
    weatherSymbolText(weatherSymbol({ cloudCover: 60, precipitationMm: 0.2, snowfallCm: 0.2 })),
    'Partly cloudy, light snow',
  );
  assert.equal(weatherSymbolText(weatherSymbol({ cloudCover: 95, precipitationMm: 1, snowfallCm: 0.7 })), 'Snow');
  assert.equal(weatherSymbolText(weatherSymbol({ cloudCover: 0, sunAltitude: 20 })), 'Sunny');
  assert.equal(weatherSymbolText(weatherSymbol({ cloudCover: 0, sunAltitude: -20 })), 'Clear');
  assert.equal(weatherSymbolText(weatherSymbol({ cloudCover: 100, inCloud: true })), 'Fog');
});
