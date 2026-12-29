// Map and terrain tiles, in four kinds (docs/PLAN-tilesets.md, docs/PLAN-local-stack.md). Provider tiles come from the
// provider's server. Relayed tiles are a provider's too, passed on by our Worker (services/edge, `/api/relay`) where the
// app can't read the provider itself (no CORS: IGMI's map of Italy), with Cloudflare's cache in front. A prebuilt tile set is cut ahead into one PMTiles file that we host (`tilesets/<name>.pmtiles` in
// the bucket), read tile by tile by the Worker (services/edge). A provider's tile archive is one PMTiles file on its own
// server, read by range (swisstopo's maps, for offline packs). Where each kind is fetched from is known by the code
// that fetches it (apps/app/src/map/tileFetch.ts), not here.
import { MAPS } from './maps/index';
import { ROCK } from './rock';
import type { MapSource } from './maps/types';

type TileGrid = {
  tileSize: number;
  minzoom?: number;
  maxzoom: number;
};

export type ProviderTiles = TileGrid & {
  /**
   * The provider's tiles: {z}, {x}, {y} in its own order, or {bbox} for a service asked by box (Web Mercator metres:
   * west,south,east,north).
   */
  url: string;
  /** Terrain only: the tile is heights in metres as plain little-endian 32-bit floats, north first, not a picture. */
  heights?: 'float32';
};

export type TilesetTiles = TileGrid & {
  /**
   * A tile set we build ourselves (Austria's BEV map: pipeline/packs/build_bev_map.py), by name: lower-case letters,
   * digits and dashes. No provider behind it: where it has no tile, the map under it shows.
   */
  tileset: string;
  /** Vector tiles, drawn by the app (apps/app/src/map/vector/), not pictures. A pack keeps them as they are. */
  vector?: true;
  /** Vector tiles only: the map zoom the drawing ends at where paper maps are preferred, as its country's paper map takes
   *  over from there. Else it is drawn at every zoom. */
  drawnTo?: number;
};

export type ArchiveTiles = TileGrid & {
  /**
   * A provider's own tile archive, one PMTiles file on its server, read tile by tile with range requests. swisstopo
   * asks for offline use to go through its download service, which publishes its maps this way, not through its WMTS.
   */
  pmtiles: string;
};

export type RelayTiles = TileGrid & {
  /** The name our Worker passes it on under (`/api/relay/<name>/{z}/{x}/{y}`): lower-case letters, digits and dashes. */
  relay: string;
  /** The provider's tiles, as the Worker asks for them: {z}, {x}, {y} in its own order. */
  upstream: string;
};

export type TileSource = ProviderTiles | TilesetTiles | ArchiveTiles | RelayTiles;

/** One of our prebuilt tile sets. */
export const isTileset = (t: TileSource): t is TilesetTiles => 'tileset' in t;

/** One of our sets that the app draws itself. */
export const isVector = (t: TileSource): t is TilesetTiles => isTileset(t) && !!t.vector;

/** A provider's tile archive (PMTiles). */
export const isArchive = (t: TileSource): t is ArchiveTiles => 'pmtiles' in t;

/** A provider's tiles, passed on by our Worker. */
export const isRelay = (t: TileSource): t is RelayTiles => 'relay' in t;

/** Tiles from our own API (/api): prebuilt sets and relayed providers. Where it can't be reached, they are missing. */
export const fromOurApi = (t: TileSource) => isTileset(t) || isRelay(t);

/** Where a tile set's file is in the bucket, and in a folder of them (`<name>.pmtiles`). */
export const tilesetKey = (name: string) => `tilesets/${name}.pmtiles`;

/** A tile set's tiles under a host's base (`…/api/tilesets`): `<base>/<name>/{z}/{x}/{y}`. */
export const tilesetTileUrl = (base: string, name: string, z: number, x: number, y: number) =>
  `${base}/${name}/${z}/${x}/${y}`;

/** Every tile source of the maps: each edition's tiles, its pack tiles and its overlays. */
function* sourcesOf(maps: MapSource[]): Generator<TileSource> {
  for (const m of maps)
    for (const v of Object.values(m.variants)) {
      if (!v || 'desaturate' in v) continue;
      yield v.tiles;
      if (v.packTiles) yield v.packTiles;
      for (const o of v.over ?? []) yield o.tiles;
    }
}

/** The prebuilt tile sets the maps use, by name; with all maps, the drawn rock too. */
export function tilesets(maps: MapSource[] = MAPS): Map<string, TilesetTiles> {
  const out = new Map<string, TilesetTiles>();
  for (const t of sourcesOf(maps)) {
    if (!isTileset(t)) continue;
    if (!/^[a-z0-9-]+$/.test(t.tileset)) throw new Error(`Bad tile set name ${t.tileset}`);
    out.set(t.tileset, t);
  }
  if (maps === MAPS) for (const r of ROCK) out.set(r.tiles.tileset, r.tiles);
  return out;
}

/**
 * The providers our Worker passes on, by name. The Worker makes the maps with its keys (`createMaps`), so a keyed
 * map's upstream address carries its key there, and only there.
 */
export function relays(maps: MapSource[] = MAPS): Map<string, RelayTiles> {
  const out = new Map<string, RelayTiles>();
  for (const t of sourcesOf(maps)) {
    if (!isRelay(t)) continue;
    if (!/^[a-z0-9-]+$/.test(t.relay)) throw new Error(`Bad relay name ${t.relay}`);
    out.set(t.relay, t);
  }
  return out;
}

/** The address MapLibre may fetch a tile from itself (the provider's own, open to us); none: through our protocol. */
export const directUrl = (t: TileSource): string | undefined =>
  isTileset(t) || isArchive(t) || isRelay(t) ? undefined : t.url;

/** A relayed provider's tiles under a host's base (`…/api/relay`): `<base>/<name>/{z}/{x}/{y}`. */
export const relayTileUrl = tilesetTileUrl;

const fill = (url: string, z: number, x: number, y: number) =>
  url.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`);

/** Half the width of the Web Mercator world, metres. */
const HALF_WORLD = 20037508.342789244;
/** A tile's box in Web Mercator metres: west,south,east,north. */
function metres(z: number, x: number, y: number): string {
  const side = (2 * HALF_WORLD) / 2 ** z;
  return [x * side - HALF_WORLD, HALF_WORLD - (y + 1) * side, (x + 1) * side - HALF_WORLD, HALF_WORLD - y * side].join(
    ',',
  );
}

/** A tile's address at the provider. */
export const providerTileUrl = (t: ProviderTiles, z: number, x: number, y: number) =>
  fill(t.url, z, x, y).replace('{bbox}', () => metres(z, x, y));

/** A relayed tile's address at the provider (the Worker's side). */
export const upstreamTileUrl = (t: RelayTiles, z: number, x: number, y: number) => fill(t.upstream, z, x, y);
