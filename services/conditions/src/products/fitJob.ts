// Fitting one coarse tile from the packed files of the finer tiles around it: unpack, fit, pack. Pure and
// synchronous, so it runs the same on a worker thread (shared/fitPool.ts) or, without workers, in the process.
import { gunzipSync, gzipSync } from 'node:zlib';
import { aggregateTile, decodeTile, encodeTile, tileKey, type TileId, type WeatherGrid } from '@snowy/core';

export type FitInput = { parent: TileId; run: string; files: { id: TileId; file: Uint8Array }[] };

/** The coarse tile, packed (gzip), or undefined when every finer tile under it is empty (no land). */
export function fitFiles({ parent, run, files }: FitInput): Uint8Array | undefined {
  const grids = new Map<string, WeatherGrid>();
  for (const { id, file } of files) {
    const { header, grid } = decodeTile(new Uint8Array(gunzipSync(file)));
    if (header.vars.length) grids.set(tileKey(id), grid);
  }
  const kids = [0, 1].flatMap((dy) => [0, 1].map((dx) => tileKey({ level: parent.level - 1, x: 2 * parent.x + dx, y: 2 * parent.y + dy })));
  if (!kids.some((k) => grids.has(k))) return undefined;
  return gzipSync(encodeTile(parent, aggregateTile(parent, (t) => grids.get(tileKey(t))), { run }));
}
