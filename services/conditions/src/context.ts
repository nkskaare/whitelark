// What the builder and the API share: the store, the weather source, the call budget, the land mask, the tile maker,
// and the small JSON state in the store (the manifest, kept places).
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { FrostAdapter, HydApiAdapter, OpenMeteoAdapter, VarsomAdapter, VegvesenAdapter } from '@snowy/adapters';
import type { StationSource } from '@snowy/core';
import type { BBox, ConditionsManifest } from '@snowy/core';
import { config, publicApi } from './config';
import { Budget } from './budget';
import { LandMask } from './mask';
import { TileStore } from './tiles';
import { StationStore } from './stations';
import { FsStore, S3Store, getJsonObject, putJsonObject, type ObjectStore } from './store';

export const MANIFEST = 'manifest.json';
const PLACES = 'state/places.json';
const OUTLINES = 'state/outlines.json';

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

  // Weather stations: each network whose key or user is set, Frost first (it carries many of the others' stations).
  const st = config.stations;
  const stationSources: StationSource[] = [
    ...(st.frostClientId ? [new FrostAdapter(st.frostClientId)] : []),
    ...(st.nveApiKey ? [new HydApiAdapter(st.nveApiKey)] : []),
    ...(st.vegvesenUser && st.vegvesenPassword ? [new VegvesenAdapter(st.vegvesenUser, st.vegvesenPassword)] : []),
  ];
  const stations = new StationStore(store);

  return {
    store, source, budget, tiles, stationSources, stations,
    mask: () => mask,
    /** Varsom's region outlines (A and B: mainland Norway and Svalbard), kept in the store, fetched again weekly. */
    async loadMask(refresh = false) {
      let o = await getJsonObject<{ at: number; rings: [number, number][][] }>(store, OUTLINES);
      if (refresh && (!o || Date.now() - o.at > 7 * 86400e3)) {
        try {
          o = { at: Date.now(), rings: await new VarsomAdapter().outlines() };
          await putJsonObject(store, OUTLINES, o);
        } catch (e) {
          console.warn(`  ✗ region outlines: ${(e as Error).message}`);
        }
      }
      if (o && o.at !== maskAt) {
        mask = new LandMask(o.rings); // new outlines only: the mask remembers the cells it has tested
        maskAt = o.at;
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
