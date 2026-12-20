// What the builder works with: the store, the weather source, the call budget, the land mask, the tile maker, and the
// manifest in the store.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { OpenMeteoAdapter, stationSources as makeStations } from '@whitelark/adapters';
import type { StationSource } from '@whitelark/core';
import { PointsPool } from './pointsPool';
import { BASE_LEVEL, MANIFEST_KEY, finestLevel, sourceInfo, type ConditionsManifest } from '@whitelark/core';
import { config, countriesUsing, inBuilt, publicApi } from './config';
import { Budget } from './budget';
import { LandMask } from '../products/mask';
import { TileStore } from '../products/tiles';
import { FitPool } from './fitPool';
import { StationStore } from '../products/stations';
import { FsStore, S3Store, getJsonObject, putJsonObject, type ObjectStore } from './store';
import { createTileStorage } from './tileStorage';

export const MANIFEST = MANIFEST_KEY;

/** A model's finest level, from the catalog's grid size (1 km: level 0); BASE_LEVEL with the public API's call limits. */
export const finestOf = (model: string) => (publicApi ? BASE_LEVEL : finestLevel(sourceInfo(model)?.resolutionKm));

export function createContext() {
  mkdirSync(config.cacheDir, { recursive: true });
  const store: ObjectStore = config.store === 's3' ? new S3Store(config.s3) : new FsStore(config.storeDir);
  const adapter = new OpenMeteoAdapter(config.openMeteoUrl);
  // Reading Open-Meteo's answers on a few threads (pointsPool.ts); none against the public API's limits.
  const source =
    config.sourceWorkers > 0 ? new PointsPool(adapter, config.openMeteoUrl, config.sourceWorkers) : adapter;
  // The call ledger is per process: fine for one builder and a few API copies against our own Open-Meteo (no
  // limits). Several copies against the public API would need a shared counter (Redis or the like).
  const budget = new Budget(config.limits, resolve(config.cacheDir, config.budgetFile));
  // Where weather is fetched: the build areas, their countries by their Natural Earth borders and their own shapes
  // (products/mask.ts).
  const mask = new LandMask((p) => inBuilt(p));
  // How the weather and daily tiles sit in the store (TILE_STORAGE: PMTiles archives or one file per tile).
  const tileStorage = createTileStorage(config.tileStorage, store, config.cacheDir);
  const tiles = new TileStore(tileStorage, source, budget, () => mask, new FitPool(config.fitWorkers), {
    memoryMB: config.memoryMB,
    hours: config.hours,
    hourlyFor: config.hourlyFor,
    requests: config.build.requests,
  });

  // Weather stations: each network the regions use (the source registry) whose key or user is set, in their order
  // (Frost first: it carries many of the others' stations).
  const st = config.stations;
  const stationSources: StationSource[] = makeStations(st);
  const stations = new StationStore(store);

  return {
    store,
    tileStorage,
    source,
    budget,
    tiles,
    stationSources,
    stations,
    mask: () => mask,
    /**
     * The mask of the built countries a source's footprint takes in (a daily product: seNorge only in Norway); the
     * whole build areas for one that covers the world (UV).
     */
    maskFor(sourceId: string) {
      if (sourceInfo(sourceId)?.footprint === 'world') return mask;
      const ids = countriesUsing(sourceId).map((c) => c.id);
      return ids.length ? new LandMask(new Set(ids)) : mask;
    },
    manifest: () => getJsonObject<ConditionsManifest>(store, MANIFEST),
    saveManifest: (m: ConditionsManifest) => putJsonObject(store, MANIFEST, m, 'public, max-age=60'),
  };
}

export type Context = ReturnType<typeof createContext>;
