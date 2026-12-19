// Map and terrain tiles, and which of them go through our tile cache (docs/PLAN-tile-cache.md). A source goes through
// it when it has a `cache` name: the app asks `<cache base>/<name>/{z}/{x}/{y}`, and the cache's origin
// (services/tiles) fetches the provider's `url` once for everyone. To put another provider behind the cache, give
// its tiles a `cache` name, after checking that its licence allows a shared cache (the plan's decision A).
//
// Two kinds of tiles (docs/PLAN-tilesets.md). Provider tiles come from the provider's server. A prebuilt tile set is
// cut ahead into one PMTiles file that we host (`tilesets/<name>.pmtiles` in the bucket), read tile by tile by the
// Worker (services/edge) and the tile service (services/tiles). Where each kind is fetched from is known by the code
// that fetches it (apps/app/src/map/tileFetch.ts), not here.
import { BASEMAPS } from './basemaps';

type TileGrid = {
  tileSize: number;
  minzoom?: number;
  maxzoom: number;
};

export type ProviderTiles = TileGrid & {
  /** The provider's tiles: {z}, {x}, {y} in its own order; {key} for an API key, which only the cache's origin adds. */
  url: string;
  /** Its name in our tile cache: lower-case letters, digits and dashes. None: always fetched from the provider. */
  cache?: string;
};

export type TilesetTiles = TileGrid & {
  /**
   * A tile set we build ourselves (Austria's BEV map: pipeline/packs/build_bev_map.py), by name: lower-case letters,
   * digits and dashes. Its name is also its name in the tile cache. No provider behind it: where it has no tile, the
   * map under it shows.
   */
  tileset: string;
};

export type TileSource = ProviderTiles | TilesetTiles;

/** One of our prebuilt tile sets. */
export const isTileset = (t: TileSource): t is TilesetTiles => 'tileset' in t;

/** A source's name in our tile cache: a tile set's own name, a provider's `cache`. */
export const cacheName = (t: TileSource): string | undefined => (isTileset(t) ? t.tileset : t.cache);

/** Where a tile set's file is in the bucket, and in a folder of them (`<name>.pmtiles`). */
export const tilesetKey = (name: string) => `tilesets/${name}.pmtiles`;

/** A tile set's tiles under a host's base (`…/api/tilesets`): `<base>/<name>/{z}/{x}/{y}`. */
export const tilesetTileUrl = (base: string, name: string, z: number, x: number, y: number) => `${base}/${name}/${z}/${x}/${y}`;

/**
 * Elevation (Terrarium PNG) for the whole world: AWS's open terrain tiles. Their sources need credit where they are used
 * (github.com/tilezen/joerd/blob/master/docs/attribution.md): in Norway the data is Kartverket's.
 */
export const TERRAIN_TILES: ProviderTiles & { attribution: string } = {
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
  const same = (a: TileSource, b: TileSource) => (isTileset(a) ? isTileset(b) && a.tileset === b.tileset : !isTileset(b) && a.url === b.url);
  for (const t of all) {
    const name = cacheName(t);
    if (!name) continue;
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Bad cache name ${name}`);
    const seen = out.get(name);
    if (seen && !same(seen, t)) throw new Error(`Two sources called ${name}`);
    out.set(name, t);
  }
  return out;
}

/** The prebuilt tile sets the maps use, by name. */
export const tilesets = (): Map<string, TilesetTiles> =>
  new Map([...cachedTileSources()].filter((e): e is [string, TilesetTiles] => isTileset(e[1])));

/** A tile's address at the provider. `key` fills {key}. */
export const providerTileUrl = (t: ProviderTiles, z: number, x: number, y: number, key = '') =>
  t.url.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`).replace('{key}', key);
