// Where things are in the bucket: the one place that knows its keys, so the conditions service that writes it and the
// Worker that serves it (services/edge) can't drift apart. Not the API's paths (tilePath, dailyPath): those are what the
// app asks for.
//
//   manifest.json                                       the latest run of each model
//   tiles/<model>/<run>/<format>/<group>.pmtiles        a model run's tiles of one group, packed
//   tiles/<model>/<run>/<format>/<group>/<l>/<x>/<y>.json  a tile made on request, beside the archive
//   daily/<product>/<day>/<format>.pmtiles              a day's build of a daily product, packed
//   core/<part>/<time>/core.json.gz                     a part's avalanche forecasts or observations (varsom, AT-07)
//   stations/list.json                                  the weather stations (gzip)
//   stations/day/<YYYY-MM-DD>.json                      every station's values in one UTC day (gzip)
import { TILE_FORMAT, dayKey, runKey, type TileGroup, type TileId } from './tiles';

export const MANIFEST_KEY = 'manifest.json';

/** A set of tiles written together: one model run's group, or one product's day. */
export type TileSet =
  { kind: 'tiles'; model: string; run: string; group: TileGroup } | { kind: 'daily'; product: string; day: string };

/** The folder of a set's run or day, every format in it: tiles/<model>/<run>/, daily/<product>/<day>/. */
export const timeFolder = (kind: TileSet['kind'], name: string, time: string) =>
  kind === 'tiles' ? `tiles/${name}/${runKey(time)}/` : `daily/${name}/${dayKey(time)}/`;

/** A set's own key, in today's format, with no ending. */
export const setKey = (s: TileSet) =>
  s.kind === 'tiles'
    ? `${timeFolder('tiles', s.model, s.run)}${TILE_FORMAT}/${s.group}`
    : `${timeFolder('daily', s.product, s.day)}${TILE_FORMAT}`;

/** A set packed as one PMTiles archive. */
export const archiveKey = (s: TileSet) => `${setKey(s)}.pmtiles`;

/** One tile of a set as a file of its own. */
export const tileFileKey = (s: TileSet, id: TileId) => `${setKey(s)}/${id.level}/${id.x}/${id.y}.json`;

/** The weather stations' list, and their values one UTC day a file (stations.ts, StationFiles). */
export const STATION_LIST_KEY = 'stations/list.json';
export const STATION_DAYS = 'stations/day/';
export const stationDayKey = (day: string) => `${STATION_DAYS}${day}.json`;
