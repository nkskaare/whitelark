// The tile cache's origin (docs/PLAN-tile-cache.md): `/tiles/<name>/{z}/{x}/{y}` → the provider's tile, for the
// sources with a cache name in @whitelark/core (cachedTileSources). It keeps nothing itself: the cache in front of it
// (nginx in infra/tiles here, a CDN in the cloud) keeps each tile a year, so a provider sees each tile about once.
//
//   PORT                 where it listens (5203)
//   PER_PROVIDER         requests at once to one provider's server (8; AWS's S3, built for many, 64); more wait in line
//   CONTACT_URL          a page about the project, sent in the User-Agent (default https://whitelark.app)
//   TILE_KEY_<NAME>      an API key for a source whose URL has {key} (NAME: its cache name, upper case, _ for -)
import { createServer, type ServerResponse } from 'node:http';
import { cachedTileSources, providerTileUrl, type TileSource } from '@whitelark/core';

const PORT = Number(process.env.PORT ?? 5203);
const PER_PROVIDER = Number(process.env.PER_PROVIDER ?? 8);
/** Servers built for many requests at once: a map server's own limit would only make our users wait. */
const PER_HOST: Record<string, number> = { 's3.amazonaws.com': 64 };
const CONTACT_URL = process.env.CONTACT_URL ?? 'https://whitelark.app';
const USER_AGENT = `Whitelark-tile-cache/1.0 (open-source ski touring map${CONTACT_URL ? `; +${CONTACT_URL}` : ''})`;
const YEAR = 365 * 24 * 3600;

const sources = cachedTileSources();
const keyOf = (name: string) => process.env[`TILE_KEY_${name.toUpperCase().replace(/-/g, '_')}`] ?? '';

/** A line per provider's server (its host): at most PER_PROVIDER requests at once. */
const lines = new Map<string, { running: number; waiting: (() => void)[] }>();
async function inLine<T>(host: string, work: () => Promise<T>): Promise<T> {
  let l = lines.get(host);
  if (!l) lines.set(host, (l = { running: 0, waiting: [] }));
  const line = l;
  if (line.running >= (PER_HOST[host] ?? PER_PROVIDER)) await new Promise<void>((go) => line.waiting.push(go));
  line.running++;
  try {
    return await work();
  } finally {
    line.running--;
    line.waiting.shift()?.();
  }
}

type Answer = { status: number; type?: string; body?: Buffer; maxAge: number };
/** The same tile asked for twice at once is fetched once. */
const fetching = new Map<string, Promise<Answer>>();

function fetchTile(name: string, s: TileSource, z: number, x: number, y: number): Promise<Answer> {
  const id = `${name}/${z}/${x}/${y}`;
  let p = fetching.get(id);
  if (p) return p;
  const url = providerTileUrl(s, z, x, y, keyOf(name));
  p = inLine(new URL(url).host, async (): Promise<Answer> => {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20_000) });
      if (res.ok && res.status !== 204) {
        return { status: 200, type: res.headers.get('content-type') ?? 'application/octet-stream', body: Buffer.from(await res.arrayBuffer()), maxAge: YEAR };
      }
      // No tile there (outside the provider's map): kept a day. Anything else: a minute, so a hiccup doesn't stick.
      if (res.status === 404 || res.status === 204) return { status: 404, maxAge: 24 * 3600 };
      console.warn(`${id}: ${res.status} from the provider`);
      return { status: 502, maxAge: 60 };
    } catch (e) {
      console.warn(`${id}: ${(e as Error).message}`);
      return { status: 504, maxAge: 60 };
    }
  }).finally(() => fetching.delete(id));
  fetching.set(id, p);
  return p;
}

function send(res: ServerResponse, a: Answer) {
  res.writeHead(a.status, {
    'Content-Type': a.type ?? 'text/plain',
    'Cache-Control': a.status === 200 ? `public, max-age=${a.maxAge}, immutable` : `public, max-age=${a.maxAge}`,
    'Access-Control-Allow-Origin': '*',
  });
  res.end(a.body ?? (a.status === 404 ? 'No tile here' : 'The provider did not answer'));
}

createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (path === '/health') return res.end('ok');
  if (path === '/tiles' || path === '/tiles/') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify([...sources].map(([name, s]) => ({ name, minzoom: s.minzoom ?? 0, maxzoom: s.maxzoom }))));
  }
  const m = path.match(/^\/tiles\/([a-z0-9-]+)\/(\d+)\/(\d+)\/(\d+)(?:\.\w+)?$/);
  const s = m && sources.get(m[1]);
  const [z, x, y] = m ? [+m[2], +m[3], +m[4]] : [];
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, { status: 405, maxAge: 0 });
  if (!m || !s || z! < (s.minzoom ?? 0) || z! > s.maxzoom || x! >= 2 ** z! || y! >= 2 ** z! || (s.url.includes('{key}') && !keyOf(m[1])))
    return send(res, { status: 404, maxAge: 24 * 3600 });
  send(res, await fetchTile(m[1], s, z!, x!, y!));
}).listen(PORT, () => console.log(`Tile cache origin on :${PORT}: ${[...sources.keys()].join(', ')}`));
