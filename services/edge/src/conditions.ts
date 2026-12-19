// The conditions, read straight from the bucket the builder (services/conditions) writes: the manifest, weather and
// daily tiles, the core files, the cells around a point (/cells) and the weather stations. Nothing is made on request:
// outside the built regions there is no weather.
//
//   GET /api/conditions/manifest.json                                    latest run per model, the core files
//   GET /api/conditions/tiles/<model>/<run>/<group>/<level>/<x>/<y>.json  one weather tile (gzip; core/tiles.ts)
//   GET /api/conditions/tile/<model>/<group>/<level>/<x>/<y>             the same, latest run
//   GET /api/conditions/daily/<product>/<day>/<level>/<x>/<y>.json       daily history / snow model tile
//   GET /api/conditions/core/<region>/<time>/core.json.gz                a region's avalanche data (gzip)
//   GET /api/conditions/cells?bbox=s,w,n,e                               every model and daily product around a box
//   GET /api/conditions/stations                                         the weather stations
//   GET /api/conditions/stations/latest                                  each station's latest values (at most 6 h old)
//   GET /api/conditions/stations/at/<ISO hour>                           every station's values in that hour
//   GET /api/conditions/stations/<id>?hours=72&end=<ISO hour>            one station, hour by hour
import {
  LatticeArchive, MANIFEST_KEY, MAX_LEVEL, MIN_LEVEL, PREBUILT_GROUPS, PmResolvedCache, StationFiles, TILE_GROUPS, TooLarge, archiveKey,
  cellsFor, dayKey, decodeTile, encodeTile, runKey, streamGzip, tileBBox, tileFileKey, tileGeometry, unpack,
  type BBox, type ConditionsManifest, type TileGrid, type TileGroup, type TileId, type TileSet,
} from '@whitelark/core';
import { ArchiveMissing, BucketSource, type Answer, type Bucket } from './bucket';

export type { Answer, Bucket };

const IMMUTABLE = 'public, max-age=31536000, immutable', MINUTE = 'public, max-age=60', FIVE = 'public, max-age=300';
const HOUR = 3600e3;

// Kept between requests in the same Worker instance. Results only, never reads under way: a Worker may not wait for
// another request's read.
const directories = new PmResolvedCache(100);
let manifest: { at: number; m: ConditionsManifest } | undefined;
let stationFiles: StationFiles | undefined;

/**
 * Whether bytes are still gzip. A file stored with `Content-Encoding: gzip` (core and station files) comes back already
 * unpacked: fetch, which reads the bucket here, unpacks such answers itself. Tiles inside an archive stay packed.
 */
const packed = (b: ArrayBuffer | Uint8Array) => streamGzip.detect(b instanceof Uint8Array ? b : new Uint8Array(b));

/** A stored JSON file, unpacked; undefined when there is none. */
async function readJson<T>(bucket: Bucket, key: string): Promise<T | undefined> {
  const o = await bucket.get(key);
  const b = o?.arrayBuffer && new Uint8Array(await o.arrayBuffer());
  return b ? (JSON.parse(new TextDecoder().decode(await unpack(streamGzip, b))) as T) : undefined;
}

/** A built tile, decoded. */
async function decoded(bucket: Bucket, set: TileSet, id: TileId): Promise<TileGrid | undefined> {
  const b = await stored(bucket, set, id);
  return b && decodeTile<TileGrid>(await unpack(streamGzip, new Uint8Array(b))).grid;
}

/** JSON made here, rounded to two decimals with NaN as null: small (one point: ~40 KB gzipped). */
const json = (value: unknown, cache: string): Answer => ({
  body: new TextEncoder().encode(JSON.stringify(value, (_k, v) => (typeof v === 'number' ? (Number.isFinite(v) ? Math.round(v * 100) / 100 : null) : v))),
  gzip: false, cache,
});
const bad = (message: string, status = 400): Answer => ({ body: new TextEncoder().encode(JSON.stringify({ error: message })), gzip: false, cache: 'no-store', status });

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

/** The answer to a path under /api/conditions, or undefined when it isn't in the bucket. */
export async function handle(url: URL, bucket: Bucket): Promise<Answer | undefined> {
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'api' || parts[1] !== 'conditions') return undefined;
  const [what, ...rest] = parts.slice(2);

  if (what === 'core' && rest.length === 3) {
    if (!rest.every((s) => /^[\w-]+(\.json\.gz)?$/.test(s))) return undefined;
    const body = await (await bucket.get(`core/${rest.join('/')}`))?.arrayBuffer?.();
    return body && { body, gzip: packed(body), cache: IMMUTABLE };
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
    if (body) return { body, gzip: packed(body), cache };
    // The builder leaves out tiles without land; a group or a place it doesn't build is simply not here.
    const box = tileBBox(id), built = PREBUILT_GROUPS.includes(group) && (mm.builtAll ?? (mm.built ? [mm.built] : [])).some((b) => touches(b, box));
    return built ? { body: await emptyTile(id, model, mm.builtAt ?? run, run), gzip: true, cache } : undefined;
  }

  if (what === 'cells' && !rest.length) {
    const [south, west, north, east] = (url.searchParams.get('bbox') ?? '').split(',').map(Number);
    if (![south, west, north, east].every(Number.isFinite) || north < south || east < west) return bad('bbox=south,west,north,east');
    try {
      return json(await cellsFor(m, { south, west, north, east }, (set, id) => decoded(bucket, set, id)), FIVE);
    } catch (e) {
      if (e instanceof TooLarge) return bad(e.message);
      throw e;
    }
  }

  if (what === 'stations') {
    const st = (stationFiles ??= new StationFiles(<T>(key: string) => readJson<T>(bucket, key)));
    const list = await st.stations();
    if (!list) return undefined;
    if (!rest.length) return json(list, 'public, max-age=3600');
    if (rest[0] === 'latest' && rest.length === 1) return json(await st.latest(), FIVE);
    if (rest[0] === 'at' && rest.length === 2) {
      const t = Math.round(Date.parse(rest[1]) / HOUR) * HOUR;
      if (!Number.isFinite(t)) return bad('at/<ISO hour>');
      // An hour more than 3 h back no longer changes much (late values and corrections come within that).
      return json({ time: new Date(t).toISOString(), values: await st.at(t) }, Date.now() - t > 3 * HOUR ? 'public, max-age=86400' : FIVE);
    }
    const station = rest.length === 1 ? list.stations.find((x) => x.id === decodeURIComponent(rest[0])) : undefined;
    if (!station) return undefined;
    const hours = Math.min(14 * 24, Math.max(1, Number(url.searchParams.get('hours')) || 72));
    const endQ = url.searchParams.get('end');
    const end = Math.floor((endQ ? Date.parse(endQ) : Date.now()) / HOUR) * HOUR;
    if (!Number.isFinite(end)) return bad('end=<ISO hour>');
    return json(await st.series(station, end, hours), FIVE);
  }

  // daily/<product>/<day>/<l>/<x>/<y>.json
  if (what === 'daily' && rest.length === 5) {
    const [product, key] = rest, id = tileId(...(rest.slice(-3) as [string, string, string]));
    const d = m.daily && Object.hasOwn(m.daily, product) ? m.daily[product] : undefined, day = d?.days.find((x) => dayKey(x) === key);
    if (!id || !d || !day) return undefined;
    const body = await stored(bucket, { kind: 'daily', product, day }, id);
    return body ? { body, gzip: packed(body), cache: IMMUTABLE } : { body: await emptyTile(id, product, d.builtAt), gzip: true, cache: IMMUTABLE };
  }
  return undefined;
}
