// The conditions API's built-ahead half, read straight from the bucket: the manifest, weather and daily tiles and the
// core files, at the same paths as services/conditions (src/api.ts). What that service makes on request (/cells,
// /stations, /places, a tile outside the built boxes) isn't here: those answer 404, and the app does without.
import {
  LatticeArchive, MANIFEST_KEY, MAX_LEVEL, MIN_LEVEL, PREBUILT_GROUPS, PmEtagMismatch, PmResolvedCache, TILE_GROUPS, archiveKey, dayKey,
  encodeTile, runKey, streamGzip, tileBBox, tileFileKey, tileGeometry, type BBox, type ConditionsManifest, type PmSource,
  type TileGroup, type TileId, type TileSet,
} from '@whitelark/core';

/** The part of an R2 bucket used here (the tests pass a folder). */
export interface Bucket {
  get(key: string, options?: { range?: { offset: number; length: number }; onlyIf?: { etagMatches: string } }): Promise<BucketObject | null>;
}
/** `arrayBuffer` is missing when `onlyIf` didn't hold. */
type BucketObject = { httpEtag: string; etag: string; arrayBuffer?: () => Promise<ArrayBuffer> };

export type Answer = { body: ArrayBuffer | Uint8Array<ArrayBuffer>; gzip: boolean; cache: string };

const IMMUTABLE = 'public, max-age=31536000, immutable', MINUTE = 'public, max-age=60';

/** An archive in the bucket as a byte-range source. The etag guards against an archive replaced between two reads. */
class BucketSource implements PmSource {
  constructor(private bucket: Bucket, private key: string) {}
  getKey() { return this.key; }
  async getBytes(offset: number, length: number, _signal?: AbortSignal, etag?: string) {
    const o = await this.bucket.get(this.key, { range: { offset, length }, onlyIf: etag ? { etagMatches: etag } : undefined });
    if (!o) throw new ArchiveMissing(this.key);
    if (!o.arrayBuffer) throw new PmEtagMismatch();
    return { data: await o.arrayBuffer(), etag: o.etag };
  }
}
class ArchiveMissing extends Error {}

// Kept between requests in the same Worker instance. Results only, never reads under way: a Worker may not wait for
// another request's read.
const directories = new PmResolvedCache(100);
let manifest: { at: number; m: ConditionsManifest } | undefined;

async function getManifest(bucket: Bucket) {
  if (!manifest || Date.now() - manifest.at > 30e3) {
    const o = await bucket.get(MANIFEST_KEY);
    if (!o?.arrayBuffer) return undefined;
    manifest = { at: Date.now(), m: JSON.parse(new TextDecoder().decode(await o.arrayBuffer())) as ConditionsManifest };
  }
  return manifest.m;
}

/** A tile as stored (packed): from its set's archive, else a file of its own. */
async function stored(bucket: Bucket, set: TileSet, id: TileId): Promise<ArrayBuffer | Uint8Array<ArrayBuffer> | undefined> {
  try {
    const b = await new LatticeArchive(new BucketSource(bucket, archiveKey(set)), directories).tile(id);
    if (b) return b as Uint8Array<ArrayBuffer>;
  } catch (e) {
    if (!(e instanceof ArchiveMissing)) throw e;
  }
  return (await bucket.get(tileFileKey(set, id)))?.arrayBuffer?.();
}

/** A tile with nothing in it: sea or abroad, inside a box that was built. Same as the service sends. */
const emptyTile = (id: TileId, name: string, builtAt: string, run?: string) =>
  streamGzip.compress(encodeTile(id, {
    model: { id: name, name, provider: '', resolutionKm: 0 }, source: name, fetchedAt: builtAt, ...tileGeometry(id), times: [], values: {},
  }, { run })) as Promise<Uint8Array<ArrayBuffer>>;

const tileId = (l: string, x: string, y: string): TileId | undefined => {
  const [level, i, j] = [l, x, y.replace(/\.json$/, '')].map((s) => (/^\d{1,5}$/.test(s) ? Number(s) : NaN));
  return Number.isInteger(level) && level >= MIN_LEVEL && level <= MAX_LEVEL && Number.isInteger(i) && Number.isInteger(j) ? { level, x: i, y: j } : undefined;
};

const touches = (a: BBox, b: BBox) => a.south < b.north && a.north > b.south && a.west < b.east && a.east > b.west;

/** The answer to a path under /api, or undefined when it isn't in the bucket. */
export async function handle(pathname: string, bucket: Bucket): Promise<Answer | undefined> {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'api' || parts[1] !== 'conditions') return undefined;
  const [what, ...rest] = parts.slice(2);

  if (what === 'core' && rest.length === 3) {
    if (!rest.every((s) => /^[\w-]+(\.json\.gz)?$/.test(s))) return undefined;
    const body = await (await bucket.get(`core/${rest.join('/')}`))?.arrayBuffer?.();
    return body && { body, gzip: true, cache: IMMUTABLE };
  }

  const m = await getManifest(bucket);
  if (!m) return undefined;
  if (what === 'manifest.json' && !rest.length) return { body: new TextEncoder().encode(JSON.stringify(m)), gzip: false, cache: MINUTE };

  // tiles/<model>/<run>/<group>/<l>/<x>/<y>.json, and tile/<model>/<group>/<l>/<x>/<y>: the latest run.
  if ((what === 'tiles' && rest.length === 6) || (what === 'tile' && rest.length === 5)) {
    const latest = what === 'tile', model = rest[0], group = rest[latest ? 1 : 2] as TileGroup;
    const id = tileId(...(rest.slice(-3) as [string, string, string]));
    const mm = Object.hasOwn(m.models, model) ? m.models[model] : undefined;
    const run = latest ? mm?.run : mm?.runs.find((r) => runKey(r) === rest[1]);
    if (!id || !mm || !run || !Object.hasOwn(TILE_GROUPS, group)) return undefined;
    const cache = latest ? MINUTE : IMMUTABLE;
    const body = await stored(bucket, { kind: 'tiles', model, run, group }, id);
    if (body) return { body, gzip: true, cache };
    // The builder leaves out tiles without land; a group or a place it doesn't build is simply not here.
    const box = tileBBox(id), built = PREBUILT_GROUPS.includes(group) && (mm.builtAll ?? (mm.built ? [mm.built] : [])).some((b) => touches(b, box));
    return built ? { body: await emptyTile(id, model, mm.builtAt ?? run, run), gzip: true, cache } : undefined;
  }

  // daily/<product>/<day>/<l>/<x>/<y>.json
  if (what === 'daily' && rest.length === 5) {
    const [product, key] = rest, id = tileId(...(rest.slice(-3) as [string, string, string]));
    const d = m.daily && Object.hasOwn(m.daily, product) ? m.daily[product] : undefined, day = d?.days.find((x) => dayKey(x) === key);
    if (!id || !d || !day) return undefined;
    const body = await stored(bucket, { kind: 'daily', product, day }, id);
    return { body: body ?? (await emptyTile(id, product, d.builtAt)), gzip: true, cache: IMMUTABLE };
  }
  return undefined;
}
