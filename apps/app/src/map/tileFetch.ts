// Map and terrain tiles, by kind (docs/PLAN-tilesets.md, docs/PLAN-local-stack.md). Each kind knows where its tiles are:
// provider tiles at the provider, our prebuilt tile sets at our own API (/api/tilesets, the Worker in services/edge), a
// provider's tile archive (PMTiles) by range requests to its server.
import {
  isArchive,
  isRelay,
  isTileset,
  probeTile,
  providerTileUrl,
  relayTileUrl,
  tilesetTileUrl,
  type Drawn,
  type TileLayer,
  type TileSource,
} from '@whitelark/core';
import { PMTiles } from 'pmtiles';
import { DATA_BASE } from '../data/base';
import { requestFailed } from '../log/log';

const TILESETS_BASE = `${DATA_BASE}/api/tilesets`,
  RELAY_BASE = `${DATA_BASE}/api/relay`;

/** Our API failed for a moment (not reachable, or an error that isn't a 404): `retryAt` (performance.now()) says when to
 *  ask again. */
export class ApiDown extends Error {
  constructor(readonly retryAt: number) {
    super('Our API does not answer');
  }
}

/** After a failure, a pause without asking: 2 s, then twice as long each time it still fails, up to a minute. Our tile
 *  sets and the relayed providers each have their own: a provider's failure must not take our own maps down. */
const FIRST_PAUSE_MS = 2_000,
  LAST_PAUSE_MS = 60_000;
type Health = { downUntil: number; pause: number };
const setsHealth: Health = { downUntil: 0, pause: 0 },
  relayHealth: Health = { downUntil: 0, pause: 0 };

/** A tile from our API (a set of ours, a relayed provider); undefined for none (a 404). Throws ApiDown when it fails. */
async function ourApiTile(address: string, h: Health, signal?: AbortSignal): Promise<ArrayBuffer | undefined> {
  if (performance.now() < h.downUntil) throw new ApiDown(h.downUntil);
  try {
    const res = await fetch(address, { signal });
    if (!res.ok && res.status !== 404) throw new Error(`${res.status} for ${address}`);
    const data = res.ok ? await res.arrayBuffer() : undefined;
    h.pause = 0;
    return data;
  } catch (e) {
    if (signal?.aborted) throw e;
    // Tiles asked for together fail together: that is one failure.
    if (performance.now() >= h.downUntil) {
      h.pause = Math.min(LAST_PAUSE_MS, h.pause * 2 || FIRST_PAUSE_MS);
      h.downUntil = performance.now() + h.pause;
      requestFailed('our map tiles did not load, pausing', { err: e, part: h === relayHealth ? 'relay' : 'tilesets' });
    }
    throw new ApiDown(h.downUntil);
  }
}

type OurSet = Pick<Drawn, 'tiles' | 'area'>;
/** Is each set missing, asked once: by name. A failure is no answer, and is forgotten. */
const asked = new Map<string, Promise<boolean>>();
/**
 * Is one of our sets missing: never uploaded, as a self-hosted stack may have it? Only a 404 for its probe tile (some
 * 10–100 KB, needed zoomed out anyway) says so. Throws when our API fails.
 */
export function askMissing(d: OurSet): Promise<boolean> {
  const { tileset } = d.tiles;
  let a = asked.get(tileset);
  if (!a) {
    const { z, x, y } = probeTile(d);
    a = ourApiTile(tilesetTileUrl(TILESETS_BASE, tileset, z, x, y), setsHealth).then(
      (t) => !t,
      (e) => {
        asked.delete(tileset);
        throw e;
      },
    );
    asked.set(tileset, a);
  }
  return a;
}
/** Is a set known to be missing? While our API fails it counts as there: the maps under it would only flash up until
 *  ours is back. */
export const isMissing = (d: OurSet): Promise<boolean> => askMissing(d).catch(() => false);

/** One reader per archive: it keeps the archive's directories, so each later tile is one range request. */
const archives = new Map<string, PMTiles>();
async function fromArchive(url: string, z: number, x: number, y: number, signal: AbortSignal) {
  let a = archives.get(url);
  if (!a) archives.set(url, (a = new PMTiles(url)));
  const t = await a.getZxy(z, x, y, signal);
  return t?.data;
}

/**
 * Plain heights as a Terrarium picture (PNG, lossless), as the other terrain sources send. A tile with a hole in it (sea,
 * past the survey) is no tile: the next source makes all of it, and no edge shows inside a tile.
 */
async function asTerrarium(data: ArrayBuffer, side: number): Promise<ArrayBuffer | undefined> {
  if (data.byteLength < 4 * side * side) throw new Error('The height service sent no heights');
  // Kartverket's answer goes on after the heights, with which pixels are valid: the -9999 in them says so too.
  const heights = new DataView(data),
    px = new Uint8ClampedArray(4 * side * side);
  for (let k = 0; k < side * side; k++) {
    const h = heights.getFloat32(4 * k, true);
    if (!(h > -500 && h < 9000)) return undefined;
    const v = Math.round((h + 32768) * 256);
    px[4 * k] = v >> 16;
    px[4 * k + 1] = (v >> 8) & 255;
    px[4 * k + 2] = v & 255;
    px[4 * k + 3] = 255;
  }
  const canvas = new OffscreenCanvas(side, side);
  canvas.getContext('2d')!.putImageData(new ImageData(px, side, side), 0, 0);
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

/** A tile's bytes; undefined where there is no tile (404). Throws when the provider fails (ApiDown: our API), or on
 *  abort. */
export async function mapTile(
  s: TileSource,
  z: number,
  x: number,
  y: number,
  signal: AbortSignal,
): Promise<ArrayBuffer | undefined> {
  if (isTileset(s)) return ourApiTile(tilesetTileUrl(TILESETS_BASE, s.tileset, z, x, y), setsHealth, signal);
  if (isRelay(s)) return ourApiTile(relayTileUrl(RELAY_BASE, s.relay, z, x, y), relayHealth, signal);
  if (isArchive(s)) return fromArchive(s.pmtiles, z, x, y, signal);
  const res = await fetch(providerTileUrl(s, z, x, y), { signal });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`${res.status} for ${s.url} ${z}/${x}/${y}`);
  const data = await res.arrayBuffer();
  return s.heights ? asTerrarium(data, s.tileSize) : data;
}

/** Where the base map's tiles come from: the network, or the offline pack open (data/packStore.ts). */
export interface MapTiles {
  /** A layer's tile, as `mapTile`. */
  tile(l: TileLayer, z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer | undefined>;
  /** Is one of our sets known to be missing, so that the maps under it show? */
  missing(d: OurSet): Promise<boolean>;
}
export const onlineTiles: MapTiles = {
  tile: (l, z, x, y, signal) => mapTile(l.tiles, z, x, y, signal),
  missing: isMissing,
};

/** As `mapTile`, with no tile where our API fails: for the terrain, where the next source then stands in. */
export const fetchTile: typeof mapTile = (...tile) =>
  mapTile(...tile).catch((e) => {
    if (e instanceof ApiDown) return undefined;
    throw e;
  });
