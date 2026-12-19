// Our prebuilt tile sets (docs/PLAN-tilesets.md): `/api/tilesets/<name>/{z}/{x}/{y}` → a tile from
// `tilesets/<name>.pmtiles` in the bucket, read by byte range. Only the sets the maps use (`tilesets()` in
// @whitelark/core). One file per set, the latest build: a new build replaces it, and cached tiles go stale within a week.
import { PmResolvedCache, PmTiles, pmTileMime, tilesetKey, tilesets } from '@whitelark/core';
import { ArchiveMissing, BucketSource, type Answer, type Bucket } from './bucket';

const WEEK = 'public, max-age=604800', DAY = 'public, max-age=86400';
const SETS = tilesets();

// Kept between requests in the same Worker instance (see conditions.ts).
const directories = new PmResolvedCache(100);

/** No tile there (outside the map, or the set not uploaded): kept a day. */
const none = (): Answer => ({ body: new TextEncoder().encode('No tile here'), gzip: false, cache: DAY, type: 'text/plain', status: 404 });

/** The answer to a path under /api/tilesets, or undefined when the path isn't one. */
export async function handleTileset(pathname: string, bucket: Bucket): Promise<Answer | undefined> {
  const m = pathname.match(/^\/api\/tilesets\/([a-z0-9-]+)\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})$/);
  const set = m && SETS.get(m[1]);
  if (!m || !set) return undefined;
  const [z, x, y] = [+m[2], +m[3], +m[4]];
  if (z < (set.minzoom ?? 0) || z > set.maxzoom || x >= 2 ** z || y >= 2 ** z) return none();
  const archive = new PmTiles(new BucketSource(bucket, tilesetKey(m[1])), directories);
  try {
    const t = await archive.getZxy(z, x, y);
    if (!t) return none();
    return { body: t.data as ArrayBuffer, gzip: false, cache: WEEK, type: pmTileMime((await archive.getHeader()).tileType) };
  } catch (e) {
    if (e instanceof ArchiveMissing) return none();
    throw e;
  }
}
