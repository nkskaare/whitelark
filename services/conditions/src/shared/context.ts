// What the builder and the API share: the store, the weather source, the call budget, the land mask, the tile maker,
// and the small JSON state in the store (the manifest, kept places).
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { OpenMeteoAdapter, regionOutlines, stationSources as makeStations } from '@snowy/adapters';
import type { StationSource } from '@snowy/core';
import type { BBox, ConditionsManifest } from '@snowy/core';
import { buildPlan, config, publicApi } from './config';
import { Budget } from './budget';
import { LandMask } from '../products/mask';
import { TileStore } from '../products/tiles';
import { StationStore } from '../products/stations';
import { FsStore, S3Store, getJsonObject, putJsonObject, type ObjectStore } from './store';

export const MANIFEST = 'manifest.json';
const PLACES = 'state/places.json';
/** A region's outlines; Norway's keeps the name it had before regions. */
const outlinesPath = (regionId: string) => (regionId === 'no' ? 'state/outlines.json' : `state/outlines-${regionId}.json`);
type Outlines = { at: number; rings: [number, number][][] };
const boxRing = (b: BBox): [number, number][] => [[b.west, b.south], [b.east, b.south], [b.east, b.north], [b.west, b.north], [b.west, b.south]];

export type Place = { id: string; name?: string; bbox: BBox; models: string[]; keptAt: string };

export function createContext() {
  mkdirSync(config.cacheDir, { recursive: true });
  const store: ObjectStore = config.store === 's3' ? new S3Store(config.s3) : new FsStore(config.storeDir);
  const source = new OpenMeteoAdapter(config.openMeteoUrl);
  // The call ledger is per process: fine for one builder and a few API copies against our own Open-Meteo (no
  // limits). Several copies against the public API would need a shared counter (Redis or the like).
  const budget = new Budget(config.limits, config.refreshShare, resolve(config.cacheDir, config.budgetFile));
  let mask: LandMask | undefined, maskAt = 0;
  const tiles = new TileStore(store, source, budget, () => mask, {
    hours: config.hours, hourlyFor: config.hourlyFor, fitOnDemand: !publicApi,
  });

  // Weather stations: each network the regions use (the source registry) whose key or user is set, in their order
  // (Frost first: it carries many of the others' stations).
  const st = config.stations;
  const stationSources: StationSource[] = makeStations(st);
  const stations = new StationStore(store);

  return {
    store, source, budget, tiles, stationSources, stations,
    mask: () => mask,
    /**
     * Where weather is fetched: every built region's land. A region whose source has outlines (Norway: Varsom's A and
     * B regions, mainland and Svalbard) uses them, kept in the store and fetched again weekly; any other its box.
     */
    async loadMask(refresh = false) {
      const all: Outlines[] = [];
      for (const { region, bbox } of buildPlan) {
        if (!region.outlineFrom) { all.push({ at: 0, rings: region.outline ?? [boxRing(bbox)] }); continue; }
        const path = outlinesPath(region.id);
        let o = await getJsonObject<Outlines>(store, path);
        if (refresh && (!o || Date.now() - o.at > 7 * 86400e3)) {
          try {
            const rings = await regionOutlines(region.outlineFrom);
            if (rings?.length) { o = { at: Date.now(), rings }; await putJsonObject(store, path, o); }
          } catch (e) {
            console.warn(`  ✗ outlines of ${region.id}: ${(e as Error).message}`);
          }
        }
        if (o) all.push(o);
      }
      const at = all.reduce((s, o) => s + o.at, 0) + all.length;
      if (all.length && at !== maskAt) {
        mask = new LandMask(all.flatMap((o) => o.rings)); // new outlines only: the mask remembers the cells it has tested
        maskAt = at;
      }
      return !!mask;
    },
    manifest: () => getJsonObject<ConditionsManifest>(store, MANIFEST),
    saveManifest: (m: ConditionsManifest) => putJsonObject(store, MANIFEST, m, 'public, max-age=60'),
    places: async () => (await getJsonObject<Place[]>(store, PLACES)) ?? [],
    savePlaces: (p: Place[]) => putJsonObject(store, PLACES, p),
  };
}

export type Context = ReturnType<typeof createContext>;
