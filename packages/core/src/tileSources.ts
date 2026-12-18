// Map and terrain tiles, and which of them go through our tile cache (docs/PLAN-tile-cache.md). A source goes through
// it when it has a `cache` name: the app asks `<cache base>/<name>/{z}/{x}/{y}`, and the cache's origin
// (services/tiles) fetches the provider's `url` once for everyone. To put another provider behind the cache, give
// its tiles a `cache` name, after checking that its licence allows a shared cache (the plan's decision A).
import { BASEMAPS } from './basemaps';

export type TileSource = {
  /**
   * The provider's tiles: {z}, {x}, {y} in its own order; {key} for an API key, which only the cache's origin adds.
   * `own:<name>`: a tile set we build ourselves (pipeline/packs/build_bev_map.py), a PMTiles file only our tile
   * service has (services/tiles, OWN_TILES): no provider to fall back to.
   */
  url: string;
  tileSize: number;
  minzoom?: number;
  maxzoom: number;
  /** Its name in our tile cache: lower-case letters, digits and dashes. None: always fetched from the provider. */
  cache?: string;
};

/**
 * Elevation (Terrarium PNG) for the whole world: AWS's open terrain tiles. Their sources need credit where they are used
 * (github.com/tilezen/joerd/blob/master/docs/attribution.md): in Norway the data is Kartverket's.
 */
export const TERRAIN_TILES: TileSource & { attribution: string } = {
  url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  tileSize: 256,
  maxzoom: 15,
  cache: 'terrain',
  attribution: 'Terrain: Mapzen/AWS, © Kartverket (Norway), Copernicus EU-DEM, USGS',
};

/** Every source with a cache name, by name: what the cache's origin serves. */
export function cachedTileSources(): Map<string, TileSource> {
  const all: TileSource[] = [TERRAIN_TILES];
  for (const p of BASEMAPS) {
    if (p.tiles) all.push(p.tiles);
    for (const o of p.over ?? []) all.push(o.tiles);
  }
  const out = new Map<string, TileSource>();
  for (const t of all) {
    if (!t.cache) continue;
    if (!/^[a-z0-9-]+$/.test(t.cache)) throw new Error(`Bad cache name ${t.cache}`);
    const seen = out.get(t.cache);
    if (seen && seen.url !== t.url) throw new Error(`Two sources called ${t.cache}`);
    out.set(t.cache, t);
  }
  return out;
}

/** One of our own tile sets: only through our tile cache. */
export const isOwnTiles = (t: TileSource) => t.url.startsWith('own:');

/** A tile's address at the provider. `key` fills {key}. */
export const providerTileUrl = (t: TileSource, z: number, x: number, y: number, key = '') =>
  t.url.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`).replace('{key}', key);
