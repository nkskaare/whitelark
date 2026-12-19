// Our prebuilt tile sets (docs/PLAN-tilesets.md): `/api/tilesets/<name>/{z}/{x}/{y}` → a tile from
// `tilesets/<name>.pmtiles` in the bucket, read by byte range. Only the sets the maps use (`tilesets()` in
// @whitelark/core). One file per set, the latest build: a new build replaces it, and cached tiles go stale within a week.
import {
  PmResolvedCache,
  PmTiles,
  pmTileMime,
  tilesetKey,
  tilesets as builtSets,
  type TilesetTiles,
} from '@whitelark/core';
import { Hono } from 'hono';
import { ArchiveMissing, BucketSource, type Answer, type Bucket } from './bucket';
import { reply, type App } from './http';

const WEEK = 'public, max-age=604800',
  DAY = 'public, max-age=86400';
const SETS = builtSets();

// Kept between requests in the same Worker instance (see conditions.ts).
const directories = new PmResolvedCache(100);

/** No tile there (outside the map, or the set not uploaded): kept a day. */
const none = (): Answer => ({
  body: new TextEncoder().encode('No tile here'),
  gzip: false,
  cache: DAY,
  type: 'text/plain',
  status: 404,
});

/** The route under /api/tilesets (worker.ts mounts it): a set the maps don't use is a 404 that isn't kept. */
export const tilesets = new Hono<App>().get('/:name{[a-z0-9-]+}/:z{\\d{1,2}}/:x{\\d{1,7}}/:y{\\d{1,7}}', async (c) => {
  const { name } = c.req.param(),
    set = SETS.get(name);
  if (!set) return c.notFound();
  return reply(c, await tile(c.var.bucket, name, set, +c.req.param('z'), +c.req.param('x'), +c.req.param('y')));
});

async function tile(bucket: Bucket, name: string, set: TilesetTiles, z: number, x: number, y: number): Promise<Answer> {
  if (z < (set.minzoom ?? 0) || z > set.maxzoom || x >= 2 ** z || y >= 2 ** z) return none();
  const archive = new PmTiles(new BucketSource(bucket, tilesetKey(name)), directories);
  try {
    const t = await archive.getZxy(z, x, y);
    if (!t) return none();
    return {
      body: t.data as ArrayBuffer,
      gzip: false,
      cache: WEEK,
      type: pmTileMime((await archive.getHeader()).tileType),
    };
  } catch (e) {
    if (e instanceof ArchiveMissing) return none();
    throw e;
  }
}
