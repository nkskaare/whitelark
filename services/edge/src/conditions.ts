// The conditions, read straight from the bucket the builder (services/conditions) writes: the manifest, weather and
// daily tiles, the core files, the cells around a point (/cells) and the weather stations. Nothing is made on request:
// outside the built regions there is no weather.
//
//   GET /api/conditions/manifest.json                                    latest run per model, the core files
//   GET /api/conditions/tiles/<model>/<run>/<group>/<level>/<x>/<y>.json  one weather tile (gzip; core/tiles.ts)
//   GET /api/conditions/tile/<model>/<group>/<level>/<x>/<y>             the same, latest run
//   GET /api/conditions/daily/<product>/<day>/<level>/<x>/<y>.json       daily history / snow model tile
//   GET /api/conditions/core/<part>/<time>/core.json.gz                  a part's avalanche data (gzip; varsom, AT-07)
//   GET /api/conditions/cells?bbox=s,w,n,e                               every model and daily product around a box
//   GET /api/conditions/stations                                         the weather stations
//   GET /api/conditions/stations/latest                                  each station's latest values (at most 6 h old)
//   GET /api/conditions/stations/at/<ISO hour>                           every station's values in that hour
//   GET /api/conditions/stations/<id>?hours=72&end=<ISO hour>            one station, hour by hour
import {
  LatticeArchive,
  MANIFEST_KEY,
  MAX_LEVEL,
  MIN_LEVEL,
  PREBUILT_GROUPS,
  PmResolvedCache,
  StationFiles,
  TILE_GROUPS,
  TooLarge,
  archiveKey,
  cellsFor,
  dayKey,
  decodeTile,
  encodeTile,
  runKey,
  streamGzip,
  tileBBox,
  tileFileKey,
  tileGeometry,
  unpack,
  type BBox,
  type ConditionsManifest,
  type TileGrid,
  type TileGroup,
  type TileId,
  type TileSet,
} from '@whitelark/core';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { ArchiveMissing, BucketSource, type Answer, type Bucket } from './bucket';
import { reply, send, type App } from './http';

const IMMUTABLE = 'public, max-age=31536000, immutable',
  MINUTE = 'public, max-age=60',
  FIVE = 'public, max-age=300';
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
  body: new TextEncoder().encode(
    JSON.stringify(value, (_k, v) =>
      typeof v === 'number' ? (Number.isFinite(v) ? Math.round(v * 100) / 100 : null) : v,
    ),
  ),
  gzip: false,
  cache,
});
const bad = (message: string, status = 400): Answer => ({
  body: new TextEncoder().encode(JSON.stringify({ error: message })),
  gzip: false,
  cache: 'no-store',
  status,
});

async function getManifest(bucket: Bucket) {
  if (!manifest || Date.now() - manifest.at > 30e3) {
    const o = await bucket.get(MANIFEST_KEY);
    if (!o?.arrayBuffer) return undefined;
    manifest = { at: Date.now(), m: JSON.parse(new TextDecoder().decode(await o.arrayBuffer())) as ConditionsManifest };
  }
  return manifest.m;
}

/** A tile as stored (packed): from its set's archive, else a file of its own. */
async function stored(
  bucket: Bucket,
  set: TileSet,
  id: TileId,
): Promise<ArrayBuffer | Uint8Array<ArrayBuffer> | undefined> {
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
  streamGzip.compress(
    encodeTile(
      id,
      {
        model: { id: name, name, provider: '', resolutionKm: 0 },
        source: name,
        fetchedAt: builtAt,
        ...tileGeometry(id),
        times: [],
        values: {},
      },
      { run },
    ),
  ) as Promise<Uint8Array<ArrayBuffer>>;

const tileId = (l: string, x: string, y: string): TileId | undefined => {
  const [level, i, j] = [l, x, y.replace(/\.json$/, '')].map((s) => (/^\d{1,5}$/.test(s) ? Number(s) : NaN));
  return Number.isInteger(level) &&
    level >= MIN_LEVEL &&
    level <= MAX_LEVEL &&
    Number.isInteger(i) &&
    Number.isInteger(j)
    ? { level, x: i, y: j }
    : undefined;
};

const touches = (a: BBox, b: BBox) => a.south < b.north && a.north > b.south && a.west < b.east && a.east > b.west;

type C = { Bindings: App['Bindings']; Variables: App['Variables'] & { manifest: ConditionsManifest } };

/** The routes below need the manifest; without one the bucket has nothing built yet. */
const withManifest: MiddlewareHandler<C> = async (c, next) => {
  const m = await getManifest(c.var.bucket);
  if (!m) return c.notFound();
  c.set('manifest', m);
  await next();
};

/** A weather tile of a model's run (`latest`: the run the manifest names now). */
async function weatherTile(c: Context<C>, latest: boolean, runKeyQ: string | undefined): Promise<Answer | undefined> {
  const { model, level, x, y } = c.req.param() as Record<'model' | 'level' | 'x' | 'y', string>,
    group = c.req.param('group') as TileGroup;
  const m = c.var.manifest,
    id = tileId(level, x, y);
  const mm = Object.hasOwn(m.models, model) ? m.models[model] : undefined;
  const run = latest ? mm?.run : mm?.runs.find((r) => runKey(r) === runKeyQ);
  if (!id || !mm || !run || !Object.hasOwn(TILE_GROUPS, group)) return undefined;
  const cache = latest ? MINUTE : IMMUTABLE;
  const body = await stored(c.var.bucket, { kind: 'tiles', model, run, group }, id);
  if (body) return { body, gzip: packed(body), cache };
  // The builder leaves out tiles without land; a group or a place it doesn't build is simply not here.
  const box = tileBBox(id),
    built =
      PREBUILT_GROUPS.includes(group) && (mm.builtAll ?? (mm.built ? [mm.built] : [])).some((b) => touches(b, box));
  return built ? { body: await emptyTile(id, model, mm.builtAt ?? run, run), gzip: true, cache } : undefined;
}

/** Each segment of a core file's path. */
const CORE = '{[\\w-]+(?:\\.json\\.gz)?}' as const;

/** The routes under /api/conditions (worker.ts mounts them); a path not here, or not in the bucket, is a 404. */
export const conditions = new Hono<C>()
  .get(`/core/:part${CORE}/:time${CORE}/:file${CORE}`, async (c) => {
    const { part, time, file } = c.req.param();
    const body = await (await c.var.bucket.get(`core/${part}/${time}/${file}`))?.arrayBuffer?.();
    return reply(c, body && { body, gzip: packed(body), cache: IMMUTABLE });
  })
  .get('/manifest.json', withManifest, (c) =>
    send(new TextEncoder().encode(JSON.stringify(c.var.manifest)), { gzip: false, cache: MINUTE }),
  )
  .get('/tiles/:model/:run/:group/:level/:x/:y', withManifest, async (c) =>
    reply(c, await weatherTile(c, false, c.req.param('run'))),
  )
  .get('/tile/:model/:group/:level/:x/:y', withManifest, async (c) => reply(c, await weatherTile(c, true, undefined)))
  .get('/daily/:product/:day/:level/:x/:y', withManifest, async (c) => {
    const { product, day: key, level, x, y } = c.req.param(),
      m = c.var.manifest,
      id = tileId(level, x, y);
    const d = m.daily && Object.hasOwn(m.daily, product) ? m.daily[product] : undefined,
      day = d?.days.find((x) => dayKey(x) === key);
    if (!id || !d || !day) return c.notFound();
    const body = await stored(c.var.bucket, { kind: 'daily', product, day }, id);
    return reply(
      c,
      body
        ? { body, gzip: packed(body), cache: IMMUTABLE }
        : { body: await emptyTile(id, product, d.builtAt), gzip: true, cache: IMMUTABLE },
    );
  })
  .get('/cells', withManifest, async (c) => {
    const [south, west, north, east] = (c.req.query('bbox') ?? '').split(',').map(Number);
    if (![south, west, north, east].every(Number.isFinite) || north < south || east < west)
      return reply(c, bad('bbox=south,west,north,east'));
    try {
      return reply(
        c,
        json(
          await cellsFor(c.var.manifest, { south, west, north, east }, (set, id) => decoded(c.var.bucket, set, id)),
          FIVE,
        ),
      );
    } catch (e) {
      if (e instanceof TooLarge) return reply(c, bad(e.message));
      throw e;
    }
  })
  .get('/stations', withManifest, async (c) => {
    const list = await stations(c.var.bucket).stations();
    return reply(c, list && json(list, 'public, max-age=3600'));
  })
  .get('/stations/latest', withManifest, async (c) => {
    const st = stations(c.var.bucket);
    return reply(c, (await st.stations()) && json(await st.latest(), FIVE));
  })
  .get('/stations/at/:time', withManifest, async (c) => {
    const st = stations(c.var.bucket);
    if (!(await st.stations())) return c.notFound();
    const t = Math.round(Date.parse(c.req.param('time')) / HOUR) * HOUR;
    if (!Number.isFinite(t)) return reply(c, bad('at/<ISO hour>'));
    // An hour more than 3 h back no longer changes much (late values and corrections come within that).
    return reply(
      c,
      json(
        { time: new Date(t).toISOString(), values: await st.at(t) },
        Date.now() - t > 3 * HOUR ? 'public, max-age=86400' : FIVE,
      ),
    );
  })
  .get('/stations/:id', withManifest, async (c) => {
    const st = stations(c.var.bucket),
      id = c.req.param('id');
    const station = (await st.stations())?.stations.find((x) => x.id === id);
    if (!station) return c.notFound();
    const hours = Math.min(14 * 24, Math.max(1, Number(c.req.query('hours')) || 72));
    const endQ = c.req.query('end');
    const end = Math.floor((endQ ? Date.parse(endQ) : Date.now()) / HOUR) * HOUR;
    if (!Number.isFinite(end)) return reply(c, bad('end=<ISO hour>'));
    return reply(c, json(await st.series(station, end, hours), FIVE));
  });

/** The station files, read through the bucket of the first request (the same for every request of an instance). */
const stations = (bucket: Bucket) => (stationFiles ??= new StationFiles(<T>(key: string) => readJson<T>(bucket, key)));
