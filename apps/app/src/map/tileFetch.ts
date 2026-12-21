// Map and terrain tiles, by kind (docs/PLAN-tilesets.md, docs/PLAN-local-stack.md). Each kind knows where its tiles are:
// provider tiles at the provider, our prebuilt tile sets at our own API (/api/tilesets, the Worker in services/edge), a
// provider's tile archive (PMTiles) by range requests to its server.
import {
  isArchive,
  isRelay,
  isTileset,
  providerTileUrl,
  relayTileUrl,
  tilesetTileUrl,
  type TilesetTiles,
  type TileSource,
} from '@whitelark/core';
import { PMTiles } from 'pmtiles';
import { DATA_BASE } from '../data/base';

const TILESETS_BASE = `${DATA_BASE}/api/tilesets`,
  RELAY_BASE = `${DATA_BASE}/api/relay`;

/** After our API fails (not reachable, or the dev server's proxy can't reach it), a minute without it. */
const DOWN_MS = 60_000;
let downUntil = 0;

/** A tile from our API (a set of ours, a relayed provider); undefined for none (a 404, or our API down): the map under it shows. */
async function ourApiTile(address: string, signal: AbortSignal): Promise<ArrayBuffer | undefined> {
  if (performance.now() < downUntil) return undefined;
  try {
    const res = await fetch(address, { signal });
    if (res.ok) return await res.arrayBuffer();
    if (res.status !== 404) downUntil = performance.now() + DOWN_MS;
  } catch (e) {
    if (signal.aborted) throw e;
    downUntil = performance.now() + DOWN_MS;
  }
  return undefined;
}

/** Each set's coarsest tiles asked for by `answers`, by address. */
const asked = new Map<string, Promise<boolean>>();
/**
 * Does one of our sets answer over this tile's place? Asked once, with the set's coarsest tile there (some 10 KB), and
 * again after our API was down. Pictures under a map we draw are only loaded when it doesn't.
 */
export async function answers(s: TilesetTiles, z: number, x: number, y: number): Promise<boolean> {
  if (performance.now() < downUntil) return false;
  const up = Math.max(0, z - (s.minzoom ?? 0)),
    address = tilesetTileUrl(TILESETS_BASE, s.tileset, z - up, x >> up, y >> up);
  let a = asked.get(address);
  if (!a) {
    a = ourApiTile(address, new AbortController().signal).then((t) => !!t);
    asked.set(address, a);
  }
  if (await a) return true;
  asked.delete(address);
  return false;
}

/** One reader per archive: it keeps the archive's directories, so each later tile is one range request. */
const archives = new Map<string, PMTiles>();
async function fromArchive(url: string, z: number, x: number, y: number, signal: AbortSignal) {
  let a = archives.get(url);
  if (!a) archives.set(url, (a = new PMTiles(url)));
  const t = await a.getZxy(z, x, y, signal);
  return t?.data;
}

/** A tile's bytes; undefined where there is no tile (404). Throws when the provider fails, or on abort. */
export async function fetchTile(
  s: TileSource,
  z: number,
  x: number,
  y: number,
  signal: AbortSignal,
): Promise<ArrayBuffer | undefined> {
  if (isTileset(s)) return ourApiTile(tilesetTileUrl(TILESETS_BASE, s.tileset, z, x, y), signal);
  if (isRelay(s)) return ourApiTile(relayTileUrl(RELAY_BASE, s.relay, z, x, y), signal);
  if (isArchive(s)) return fromArchive(s.pmtiles, z, x, y, signal);
  const res = await fetch(providerTileUrl(s, z, x, y), { signal });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`${res.status} for ${s.url} ${z}/${x}/${y}`);
  return res.arrayBuffer();
}
