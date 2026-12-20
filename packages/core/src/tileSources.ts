// Map and terrain tiles, in two kinds (docs/PLAN-tilesets.md, docs/PLAN-local-stack.md). Provider tiles come from the
// provider's server. A prebuilt tile set is cut ahead into one PMTiles file that we host (`tilesets/<name>.pmtiles` in
// the bucket), read tile by tile by the Worker (services/edge). A provider's tile archive is one PMTiles file on its own
// server, read by range (swisstopo's maps, for offline packs). Where each kind is fetched from is known by the code
// that fetches it (apps/app/src/map/tileFetch.ts), not here.
import { BASEMAPS } from './basemaps';

type TileGrid = {
  tileSize: number;
  minzoom?: number;
  maxzoom: number;
};

export type ProviderTiles = TileGrid & {
  /** The provider's tiles: {z}, {x}, {y} in its own order. */
  url: string;
};

export type TilesetTiles = TileGrid & {
  /**
   * A tile set we build ourselves (Austria's BEV map: pipeline/packs/build_bev_map.py), by name: lower-case letters,
   * digits and dashes. No provider behind it: where it has no tile, the map under it shows.
   */
  tileset: string;
};

export type ArchiveTiles = TileGrid & {
  /**
   * A provider's own tile archive, one PMTiles file on its server, read tile by tile with range requests. swisstopo
   * asks for offline use to go through its download service, which publishes its maps this way, not through its WMTS.
   */
  pmtiles: string;
};

export type TileSource = ProviderTiles | TilesetTiles | ArchiveTiles;

/** One of our prebuilt tile sets. */
export const isTileset = (t: TileSource): t is TilesetTiles => 'tileset' in t;

/** A provider's tile archive (PMTiles). */
export const isArchive = (t: TileSource): t is ArchiveTiles => 'pmtiles' in t;

/** Where a tile set's file is in the bucket, and in a folder of them (`<name>.pmtiles`). */
export const tilesetKey = (name: string) => `tilesets/${name}.pmtiles`;

/** A tile set's tiles under a host's base (`…/api/tilesets`): `<base>/<name>/{z}/{x}/{y}`. */
export const tilesetTileUrl = (base: string, name: string, z: number, x: number, y: number) =>
  `${base}/${name}/${z}/${x}/${y}`;

/**
 * Elevation (Terrarium PNG) for the whole world: AWS's open terrain tiles. Their sources need credit where they are used
 * (github.com/tilezen/joerd/blob/master/docs/attribution.md): in Norway the data is Kartverket's.
 */
export const TERRAIN_TILES: ProviderTiles & { attribution: string } = {
  url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  tileSize: 256,
  maxzoom: 15,
  attribution: 'Terrain: Mapzen/AWS, © Kartverket (Norway), Copernicus EU-DEM, USGS',
};

/** The prebuilt tile sets the maps use, by name. */
export function tilesets(): Map<string, TilesetTiles> {
  const out = new Map<string, TilesetTiles>();
  for (const p of BASEMAPS)
    for (const t of [p.tiles, p.packTiles, ...(p.over ?? []).map((o) => o.tiles)]) {
      if (!t || !isTileset(t)) continue;
      if (!/^[a-z0-9-]+$/.test(t.tileset)) throw new Error(`Bad tile set name ${t.tileset}`);
      out.set(t.tileset, t);
    }
  return out;
}

/** A tile's address at the provider. */
export const providerTileUrl = (t: ProviderTiles, z: number, x: number, y: number) =>
  t.url.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`);
