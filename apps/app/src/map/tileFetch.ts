// Map and terrain tiles, through our tile cache where the source has a cache name (docs/PLAN-tile-cache.md), else from
// the provider. The map never depends on the cache: a tile it can't give comes from the provider.
import { isOwnTiles, providerTileUrl, type TileSource } from '@whitelark/core';
import { DATA_BASE } from '../data/base';

/** Where the tile cache is. VITE_TILES_URL overrides it; set empty, every tile comes from its provider. */
export const TILES_BASE: string = import.meta.env.VITE_TILES_URL ?? `${DATA_BASE}/api/tiles`;

/** Whether a source's tiles go through the cache. */
export const viaCache = (s: TileSource) => !!TILES_BASE && !!s.cache;

/** After the cache itself fails (not reachable, or the dev server's proxy can't reach it), a minute without it. */
const DOWN_MS = 60_000;
let downUntil = 0;

/** A tile's bytes; undefined where the provider has no tile (404). Throws when the provider fails, or on abort. */
export async function fetchTile(s: TileSource, z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer | undefined> {
  if (viaCache(s) && performance.now() >= downUntil) {
    try {
      const res = await fetch(`${TILES_BASE}/${s.cache}/${z}/${x}/${y}`, { signal });
      if (res.ok) return await res.arrayBuffer();
      if (res.status === 404) return undefined;
      // 502–504: the provider failed for this tile, try it directly. Anything else: the cache is down.
      if (res.status < 502 || res.status > 504) downUntil = performance.now() + DOWN_MS;
    } catch (e) {
      if (signal.aborted) throw e;
      downUntil = performance.now() + DOWN_MS;
    }
  }
  if (isOwnTiles(s)) return undefined; // our own tile set: no provider to ask, the map under it shows
  const res = await fetch(providerTileUrl(s, z, x, y), { signal });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`${res.status} for ${s.cache ?? s.url} ${z}/${x}/${y}`);
  return res.arrayBuffer();
}
