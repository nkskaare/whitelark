// Map and terrain tiles, by kind (docs/PLAN-tilesets.md, docs/PLAN-tile-cache.md). Each kind knows where its tiles are:
// - provider tiles: through our tile cache where the source has a cache name, else from the provider;
// - our prebuilt tile sets: through the tile cache when it runs, else from where we host them (TILESETS_BASE).
// The map never depends on the cache: a tile it can't give comes from the provider, or from the hosted set.
import { cacheName, isTileset, providerTileUrl, tilesetTileUrl, type TileSource } from '@whitelark/core';
import { DATA_BASE } from '../data/base';

/** Where the tile cache is. VITE_TILES_URL overrides it; set empty, every tile comes from its provider. */
export const TILES_BASE: string = import.meta.env.VITE_TILES_URL ?? `${DATA_BASE}/api/tiles`;

/** Where our prebuilt tile sets are hosted. VITE_TILESETS_URL overrides it; set empty, they show only through the cache. */
export const TILESETS_BASE: string = import.meta.env.VITE_TILESETS_URL ?? `${DATA_BASE}/api/tilesets`;

/** Whether a source's tiles go through the cache. */
export const viaCache = (s: TileSource) => !!TILES_BASE && !!cacheName(s);

/** Whether a source's tiles can come from anywhere: a tile set needs the cache or its host. */
export const reachable = (s: TileSource) => !isTileset(s) || viaCache(s) || !!TILESETS_BASE;

/** After a server fails (not reachable, or the dev server's proxy can't reach it), a minute without it. */
const DOWN_MS = 60_000;
const downUntil = { cache: 0, tilesets: 0 };

/**
 * A tile from one of our servers: its bytes, undefined for none there (404), 'skip' to ask the next place. A server
 * that fails is left a minute; 502–504 from the cache means only that its provider failed for this tile.
 */
async function fromOurs(server: keyof typeof downUntil, url: string, signal: AbortSignal): Promise<ArrayBuffer | undefined | 'skip'> {
  if (performance.now() < downUntil[server]) return 'skip';
  try {
    const res = await fetch(url, { signal });
    if (res.ok) return await res.arrayBuffer();
    if (res.status === 404) return undefined;
    if (server !== 'cache' || res.status < 502 || res.status > 504) downUntil[server] = performance.now() + DOWN_MS;
  } catch (e) {
    if (signal.aborted) throw e;
    downUntil[server] = performance.now() + DOWN_MS;
  }
  return 'skip';
}

/** A tile's bytes; undefined where there is no tile (404). Throws when the provider fails, or on abort. */
export async function fetchTile(s: TileSource, z: number, x: number, y: number, signal: AbortSignal): Promise<ArrayBuffer | undefined> {
  if (viaCache(s)) {
    const t = await fromOurs('cache', `${TILES_BASE}/${cacheName(s)}/${z}/${x}/${y}`, signal);
    if (t !== 'skip') return t;
  }
  if (isTileset(s)) {
    // No provider behind it: none from its host, and the map under it shows.
    if (!TILESETS_BASE) return undefined;
    const t = await fromOurs('tilesets', tilesetTileUrl(TILESETS_BASE, s.tileset, z, x, y), signal);
    return t === 'skip' ? undefined : t;
  }
  const res = await fetch(providerTileUrl(s, z, x, y), { signal });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`${res.status} for ${s.cache ?? s.url} ${z}/${x}/${y}`);
  return res.arrayBuffer();
}
