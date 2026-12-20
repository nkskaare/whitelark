// Map and terrain tiles, by kind (docs/PLAN-tilesets.md, docs/PLAN-local-stack.md). Each kind knows where its tiles are:
// provider tiles at the provider, our prebuilt tile sets at our own API (/api/tilesets, the Worker in services/edge), a
// provider's tile archive (PMTiles) by range requests to its server.
import { isArchive, isTileset, providerTileUrl, tilesetTileUrl, type TileSource } from '@whitelark/core';
import { PMTiles } from 'pmtiles';
import { DATA_BASE } from '../data/base';

const TILESETS_BASE = `${DATA_BASE}/api/tilesets`;

/** After our API fails (not reachable, or the dev server's proxy can't reach it), a minute without it. */
const DOWN_MS = 60_000;
let downUntil = 0;

/** A tile of one of our sets; undefined for none (a 404, or our API down): the map under it shows. */
async function fromTileset(
  name: string,
  z: number,
  x: number,
  y: number,
  signal: AbortSignal,
): Promise<ArrayBuffer | undefined> {
  if (performance.now() < downUntil) return undefined;
  try {
    const res = await fetch(tilesetTileUrl(TILESETS_BASE, name, z, x, y), { signal });
    if (res.ok) return await res.arrayBuffer();
    if (res.status !== 404) downUntil = performance.now() + DOWN_MS;
  } catch (e) {
    if (signal.aborted) throw e;
    downUntil = performance.now() + DOWN_MS;
  }
  return undefined;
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
  if (isTileset(s)) return fromTileset(s.tileset, z, x, y, signal);
  if (isArchive(s)) return fromArchive(s.pmtiles, z, x, y, signal);
  const res = await fetch(providerTileUrl(s, z, x, y), { signal });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`${res.status} for ${s.url} ${z}/${x}/${y}`);
  return res.arrayBuffer();
}
