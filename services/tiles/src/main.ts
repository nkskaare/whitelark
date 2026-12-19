// The tile cache's origin (docs/PLAN-tile-cache.md): `/tiles/<name>/{z}/{x}/{y}` → the provider's tile, for the
// sources with a cache name in @whitelark/core (cachedTileSources). It keeps nothing itself: the cache in front of it
// (nginx in infra/tiles here, a CDN in the cloud) keeps each tile a year, so a provider sees each tile about once.
//
//   PORT                 where it listens (5203)
//   PER_PROVIDER         requests at once to one provider's server (8; AWS's S3, built for many, 64); more wait in line
//   CONTACT_URL          a page about the project, sent in the User-Agent (default https://whitelark.app)
//   TILE_KEY_<NAME>      an API key for a source whose URL has {key} (NAME: its cache name, upper case, _ for -)
//   TILESETS_DIR         a folder with our prebuilt tile sets as <name>.pmtiles (default: pipeline/packs/cache, where
//                        build_bev_map.py writes). A set with a file there is read from it.
//   TILESETS_URL         where they are hosted, for a set without a file (default https://whitelark.app/api/tilesets;
//                        empty: only from the folder). docs/PLAN-tilesets.md
import { open, stat } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PmEtagMismatch, PmTiles, cachedTileSources, isTileset, pmTileMime, providerTileUrl, tilesetTileUrl, type PmSource, type TileSource,
} from '@whitelark/core';

const PORT = Number(process.env.PORT ?? 5203);
const PER_PROVIDER = Number(process.env.PER_PROVIDER ?? 8);
/** Servers built for many requests at once: a map server's own limit would only make our users wait. */
const PER_HOST: Record<string, number> = { 's3.amazonaws.com': 64 };
const CONTACT_URL = process.env.CONTACT_URL ?? 'https://whitelark.app';
const USER_AGENT = `Whitelark-tile-cache/1.0 (open-source ski touring map${CONTACT_URL ? `; +${CONTACT_URL}` : ''})`;
const YEAR = 365 * 24 * 3600, WEEK = 7 * 24 * 3600;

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

const TILESETS_DIR = process.env.TILESETS_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../pipeline/packs/cache');
const TILESETS_URL = process.env.TILESETS_URL ?? 'https://whitelark.app/api/tilesets';

/**
 * A PMTiles file on this machine, read by byte range. Its modification time is its etag: a file built anew while the
 * service runs is read anew (the reader keeps the old directory otherwise, and answers with the wrong bytes).
 */
class FileSource implements PmSource {
  constructor(private path: string) {}
  getKey() { return this.path; }
  async getBytes(offset: number, length: number, _signal?: AbortSignal, etag?: string) {
    const f = await open(this.path);
    try {
      const now = String((await f.stat()).mtimeMs);
      if (etag && etag !== now) throw new PmEtagMismatch();
      const buf = Buffer.alloc(length);
      const { bytesRead } = await f.read(buf, 0, length, offset);
      return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + bytesRead) as ArrayBuffer, etag: now };
    } finally {
      await f.close();
    }
  }
}
const archives = new Map<string, PmTiles>();
const archive = (name: string) => {
  let a = archives.get(name);
  if (!a) archives.set(name, (a = new PmTiles(new FileSource(tilesetFile(name)))));
  return a;
};
const tilesetFile = (name: string) => `${TILESETS_DIR}/${name}.pmtiles`;
const hasFile = (name: string) => stat(tilesetFile(name)).then((s) => s.isFile(), () => false);

type Answer = { status: number; type?: string; body?: Buffer; maxAge: number };
/** The same tile asked for twice at once is fetched once. */
const fetching = new Map<string, Promise<Answer>>();

/**
 * A tile of one of our prebuilt sets from its file here; none there: 404. Kept a week, not a year: a new build
 * replaces the file under the same name.
 */
async function fileTile(name: string, z: number, x: number, y: number): Promise<Answer> {
  try {
    const a = archive(name), t = await a.getZxy(z, x, y);
    return t ? { status: 200, type: pmTileMime((await a.getHeader()).tileType), body: Buffer.from(t.data), maxAge: WEEK } : { status: 404, maxAge: 24 * 3600 };
  } catch (e) {
    archives.delete(name); // read again next time
    console.warn(`${name}/${z}/${x}/${y}: ${(e as Error).message}`);
    return { status: 404, maxAge: 60 };
  }
}

async function fetchTile(name: string, s: TileSource, z: number, x: number, y: number): Promise<Answer> {
  if (isTileset(s)) {
    if (await hasFile(s.tileset)) return fileTile(s.tileset, z, x, y);
    if (!TILESETS_URL) return { status: 404, maxAge: 60 };
  }
  const id = `${name}/${z}/${x}/${y}`;
  let p = fetching.get(id);
  if (p) return p;
  // A set without a file here comes from where it is hosted, like a provider's tile.
  const url = isTileset(s) ? tilesetTileUrl(TILESETS_URL, s.tileset, z, x, y) : providerTileUrl(s, z, x, y, keyOf(name));
  const maxAge = isTileset(s) ? WEEK : YEAR;
  p = inLine(new URL(url).host, async (): Promise<Answer> => {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20_000) });
      if (res.ok && res.status !== 204) {
        return { status: 200, type: res.headers.get('content-type') ?? 'application/octet-stream', body: Buffer.from(await res.arrayBuffer()), maxAge };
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
    'Cache-Control': a.status === 200 && a.maxAge === YEAR ? `public, max-age=${a.maxAge}, immutable` : `public, max-age=${a.maxAge}`,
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
  if (!m || !s || z! < (s.minzoom ?? 0) || z! > s.maxzoom || x! >= 2 ** z! || y! >= 2 ** z! || (!isTileset(s) && s.url.includes('{key}') && !keyOf(m[1])))
    return send(res, { status: 404, maxAge: 24 * 3600 });
  send(res, await fetchTile(m[1], s, z!, x!, y!));
}).listen(PORT, () => console.log(`Tile cache origin on :${PORT}: ${[...sources.keys()].join(', ')}`));
