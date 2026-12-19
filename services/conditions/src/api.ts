// The API: holds no state of its own, so any number of copies can run. Serves the manifest, tiles and core files
// from the shared store at the same paths as the store (so a CDN in front of the bucket and this API answer the same
// URLs), and makes a tile the builder didn't (outside the build box) when it is first asked for.
//
//   GET    /manifest.json                                 latest run per model, the core file's path
//   GET    /tiles/<model>/<run>/<group>/<level>/<x>/<y>.json one weather tile (JSON, gzip; see core/tiles.ts)
//   GET    /tile/<model>/<group>/<level>/<x>/<y>          the same, latest run
//   GET    /daily/<product>/<day>/<level>/<x>/<y>.json       daily history / snow model tile (built once a day)
//   GET    /core/<region>/<time>/core.json.gz, GET /core  a region's avalanche regions, forecasts, observations (gzip)
//   GET    /cells?bbox=s,w,n,e                            all models and daily products at the finest cells around a box
//   GET    /stations                                      weather stations (list, refreshed daily)
//   GET    /stations/latest                               each station's latest values (at most 6 h old)
//   GET    /stations/at/<ISO hour>                        every station's values in that hour
//   GET    /stations/<id>?hours=72&end=<ISO hour>         one station, hour by hour
//   GET    /status                                        what runs: versions, store, budget, latest runs
//   GET    /places   POST /places   DELETE /places/<id>  places users keep offline: built with each run
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { MAX_LEVEL, MIN_LEVEL, TILE_GROUPS, dayKey, encodeTile, runKey, tileGeometry, type BBox, type ConditionsManifest, type TileGroup } from '@whitelark/core';
import { config } from './shared/config';
import { BudgetExceeded } from './shared/budget';
import { IMMUTABLE } from './products/tiles';
import { asBuffer, compression } from './shared/compression';
import { TooLarge, cellsFor } from './products/cells';
import type { Context } from './shared/context';

const GROUPS = Object.keys(TILE_GROUPS) as TileGroup[];
/** A kept place may span at most this much (about one finest tile): its pack and its builds stay small. */
const MAX_PLACE = { dLat: 1.3, dLon: 2.6 };

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

/** Text packed with `compression`, for sendFile. */
const packText = async (text: string) => asBuffer(await compression.compress(new TextEncoder().encode(text)));

/** A file packed with `compression`, sent with its Content-Encoding: the browser unpacks it. */
function sendFile(res: ServerResponse, file: Buffer, type: string, cache: string) {
  res.writeHead(200, {
    'Content-Type': type, 'Content-Encoding': compression.encoding, 'Access-Control-Allow-Origin': '*', 'Cache-Control': cache,
  });
  res.end(file);
}

async function readBody(req: IncomingMessage) {
  let s = '';
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}

export function startApi(ctx: Context) {
  // The manifest, read again every 30 s: the builder may have pointed it at a new run.
  let manifest: ConditionsManifest | undefined, readAt = 0;
  const current = async () => {
    if (Date.now() - readAt > 30e3) {
      manifest = (await ctx.manifest()) ?? manifest;
      readAt = Date.now();
    }
    return manifest;
  };

  const tile = async (res: ServerResponse, model: string, run: string, group: string, l: string, x: string, y: string, cache: string) => {
    const id = { level: Number(l), x: Number(x), y: Number(y) };
    if (!GROUPS.includes(group as TileGroup)) return send(res, 404, { error: `unknown group ${group}` });
    if (![id.level, id.x, id.y].every(Number.isInteger) || id.level < MIN_LEVEL || id.level > MAX_LEVEL) return send(res, 400, { error: 'bad tile' });
    const t = await ctx.tiles.make(model, run, group as TileGroup, id, 'request');
    sendFile(res, t.file, 'application/json', cache);
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const parts = url.pathname.split('/').filter(Boolean);
    try {
      if (req.method === 'OPTIONS') {
        return send(res, 204, '', { 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Allow-Headers': 'Content-Type' });
      }
      const m = await current();
      if (req.method === 'GET' && (parts[0] === 'manifest.json' || parts[0] === 'manifest')) {
        if (!m) return send(res, 503, { error: 'nothing built yet' }, { 'Retry-After': '60' });
        return send(res, 200, m, { 'Cache-Control': 'public, max-age=60' });
      }
      if (req.method === 'GET' && parts[0] === 'tiles' && parts.length === 7) {
        const [, model, key, group, l, x, yFile] = parts;
        const run = m?.models[model]?.runs.find((r) => runKey(r) === key);
        if (!run) return send(res, 404, { error: `no run ${key} of ${model}` });
        return await tile(res, model, run, group, l, x, yFile.replace(/\.json$/, ''), IMMUTABLE);
      }
      if (req.method === 'GET' && parts[0] === 'tile' && parts.length === 6) {
        const [, model, group, l, x, y] = parts;
        const mm = m?.models[model];
        if (!mm) return send(res, 404, { error: `no runs of ${model} yet` });
        return await tile(res, model, mm.run, group, l, x, y, 'public, max-age=60');
      }
      if (req.method === 'GET' && parts[0] === 'cells') {
        const [south, west, north, east] = (url.searchParams.get('bbox') ?? '').split(',').map(Number);
        if (![south, west, north, east].every(Number.isFinite) || north < south || east < west) return send(res, 400, { error: 'bbox=south,west,north,east' });
        if (!m) return send(res, 503, { error: 'nothing built yet' }, { 'Retry-After': '60' });
        const cells = await cellsFor(ctx, m, { south, west, north, east });
        // NaN as null, two decimals: JSON stays small (one point: ~40 KB gzipped for 4 models and 2 daily products).
        const json = JSON.stringify(cells, (_k, v) => (typeof v === 'number' ? (Number.isFinite(v) ? Math.round(v * 100) / 100 : null) : v));
        return sendFile(res, await packText(json), 'application/json', 'public, max-age=300');
      }
      if (req.method === 'GET' && parts[0] === 'daily' && parts.length === 6) {
        // Built once a day by the builder; nothing is made on request.
        const [, product, key, l, x, y] = parts;
        const d = m?.daily?.[product], day = d?.days.find((dd) => dayKey(dd) === key);
        const id = { level: Number(l), x: Number(x), y: Number(y.replace(/\.json$/, '')) };
        if (!d || !day || ![id.level, id.x, id.y].every(Number.isInteger) || id.level < MIN_LEVEL || id.level > MAX_LEVEL) return send(res, 404, { error: 'no such daily tile' });
        const file = await ctx.tileStorage.get({ kind: 'daily', product, day }, id);
        if (!file) {
          // A tile over the sea or abroad has no file; for a day that was built, answer with an empty tile (cached like
          // the others) rather than a 404 the app would ask again for.
          const empty = encodeTile(id, { model: { id: product, name: d.name, provider: '', resolutionKm: 0 }, source: product, fetchedAt: d.builtAt, ...tileGeometry(id), times: [], values: {} });
          return sendFile(res, asBuffer(await compression.compress(empty)), 'application/json', IMMUTABLE);
        }
        return sendFile(res, file, 'application/json', IMMUTABLE);
      }
      if (req.method === 'GET' && parts[0] === 'core') {
        const path = parts.length > 1 ? url.pathname.slice(1) : m?.core?.path;
        const file = path && (await ctx.store.get(path));
        if (!file) return send(res, 404, { error: 'no core file' });
        return sendFile(res, file, 'application/json', parts.length > 1 ? IMMUTABLE : 'public, max-age=300');
      }
      if (req.method === 'GET' && parts[0] === 'stations') {
        const json = async (body: unknown, cache: string) => sendFile(res, await packText(JSON.stringify(body)), 'application/json', cache);
        const list = await ctx.stations.stations();
        if (!list) return send(res, 404, { error: 'no stations yet' }, { 'Retry-After': '600' });
        if (parts.length === 1) return json(list, 'public, max-age=3600');
        if (parts[1] === 'latest') return json(await ctx.stations.latest(), 'public, max-age=300');
        if (parts[1] === 'at' && parts[2]) {
          const t = Math.round(Date.parse(parts[2]) / 3600e3) * 3600e3;
          if (!Number.isFinite(t)) return send(res, 400, { error: 'at/<ISO hour>' });
          // An hour more than 3 h back no longer changes much (late values and corrections come within that).
          return json({ time: new Date(t).toISOString(), values: await ctx.stations.at(t) }, Date.now() - t > 3 * 3600e3 ? 'public, max-age=86400' : 'public, max-age=300');
        }
        const station = list.stations.find((s) => s.id === parts[1]);
        if (!station) return send(res, 404, { error: `no station ${parts[1]}` });
        const hours = Math.min(14 * 24, Math.max(1, Number(url.searchParams.get('hours')) || 72));
        const endQ = url.searchParams.get('end');
        const end = Math.floor((endQ ? Date.parse(endQ) : Date.now()) / 3600e3) * 3600e3;
        return json(await ctx.stations.series(station, end, hours), 'public, max-age=300');
      }
      if (req.method === 'GET' && parts[0] === 'status') {
        return send(res, 200, {
          // The releases this API and the builder (its last manifest) run; null outside a released image.
          version: config.version ?? null, builder: m?.builder ?? null,
          store: ctx.store.kind, source: config.openMeteoUrl, budget: ctx.budget.status(),
          tiles: { ...ctx.tiles.stats, inMemory: ctx.tiles.memorySize() },
          manifest: m && { generatedAt: m.generatedAt, core: m.core, cores: m.cores, models: Object.fromEntries(Object.entries(m.models).map(([k, v]) => [k, { run: v.run, builtAt: v.builtAt }])) },
        });
      }
      if (parts[0] === 'places') {
        const places = await ctx.places();
        if (req.method === 'GET') return send(res, 200, places);
        if (req.method === 'POST') {
          const b = await readBody(req);
          const bbox = b.bbox as BBox;
          if (!b.id || !bbox || !(bbox.north > bbox.south && bbox.east > bbox.west)) return send(res, 400, { error: 'id and bbox are needed' });
          if (bbox.north - bbox.south > MAX_PLACE.dLat || bbox.east - bbox.west > MAX_PLACE.dLon) {
            return send(res, 400, { error: 'too large: zoom in to keep an area offline' });
          }
          const known = ctx.source.models().map((x) => x.id);
          const models = (Array.isArray(b.models) ? b.models : [known[0]]).filter((x: string) => known.includes(x));
          const place = { id: String(b.id), name: b.name, bbox, models, keptAt: new Date().toISOString() };
          await ctx.savePlaces([...places.filter((p) => p.id !== place.id), place]);
          return send(res, 200, place);
        }
        if (req.method === 'DELETE' && parts[1]) {
          await ctx.savePlaces(places.filter((p) => p.id !== parts[1]));
          return send(res, 204, '');
        }
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      if (e instanceof TooLarge) return send(res, 400, { error: e.message });
      const busy = e instanceof BudgetExceeded;
      console.warn(`  ✗ ${req.method} ${url.pathname}: ${(e as Error).message}`);
      send(res, busy ? 503 : 500, { error: (e as Error).message }, busy ? { 'Retry-After': '600' } : {});
    }
  });
  server.listen(config.port, () => console.log(`API on http://localhost:${config.port} (source ${config.openMeteoUrl}, store ${ctx.store.kind})`));
  return server;
}
