// A model's run built with a stand-in source, through the real tile store: what the manifest then says of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConditionsManifest, WeatherVariable } from '@whitelark/core';
import { buildModel } from '../src/builder';
import { TileStore } from '../src/products/tiles';
import { Budget } from '../src/shared/budget';
import type { Context } from '../src/shared/context';
import { FitPool } from '../src/shared/fitPool';
import { FsStore } from '../src/shared/store';
import { createTileStorage } from '../src/shared/tileStorage';

const DAVOS = { south: 46.7, west: 9.6, north: 46.9, east: 10 };
const LATEST = { availableAt: '2027-01-01T03:00:00.000Z', everySec: 21600 };
const TIMES = [6, 7, 8, 11, 14].map((h) => new Date(Date.UTC(2027, 0, 1, h)).toISOString());

test('the manifest says what a run holds, and a run with no values leaves the last one', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'builder-'));
  try {
    let down = false;
    // Like ICON-CH: no cloud base or top, which the real source leaves as missing values.
    const source = {
      id: 'stand-in',
      models: () => [{ id: 'icon-ch', name: 'ICON-CH', provider: 'test', resolutionKm: 1 }],
      cost: () => 1,
      points: async (_model: string, points: unknown[], req: { variables: WeatherVariable[] }) => {
        if (down) throw new Error('down');
        const values = req.variables.map((v) => [
          v,
          TIMES.map(() => points.map(() => (v === 'cloudBase' || v === 'cloudTop' ? NaN : 1))),
        ]);
        return { times: TIMES, values: Object.fromEntries(values) };
      },
    };
    const store = new FsStore(join(dir, 'store'));
    const tileStorage = createTileStorage('pmtiles', store, join(dir, 'cache'));
    const limits = { minute: 1e12, hour: 1e12, day: 1e12 };
    const tiles = new TileStore(
      tileStorage,
      source as never,
      new Budget(limits, join(dir, 'budget.json')),
      () => ({ covers: () => true, touches: () => true }) as never,
      new FitPool(0),
      { hours: 168, hourlyFor: 72, requests: 8 },
    );
    let manifest: ConditionsManifest | undefined;
    const ctx = {
      tiles,
      tileStorage,
      manifest: async () => manifest,
      saveManifest: async (m: ConditionsManifest) => void (manifest = m),
    } as unknown as Context;

    const first = '2027-01-01T00:00:00.000Z';
    await buildModel(ctx, 'icon-ch', first, LATEST, [DAVOS]);
    const m = manifest!.models['icon-ch'];
    assert.equal(m.run, first);
    assert.deepEqual(m.vars, [
      'cloudCover',
      'freezingLevel',
      'precipitation',
      'rain',
      'snowfall',
      'temperature',
      'windDirection',
      'windGust',
      'windSpeed',
    ]);
    assert.deepEqual(m.hours, { from: TIMES[0], to: TIMES[4], coarseFrom: TIMES[2] });

    down = true;
    await buildModel(ctx, 'icon-ch', '2027-01-01T06:00:00.000Z', LATEST, [DAVOS]);
    assert.equal(manifest!.models['icon-ch'].run, first, 'the source was down: the last run stays');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
