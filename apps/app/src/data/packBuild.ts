// Building an offline pack of a box on the device (docs/PLAN-packs.md, step 2; decision A). The box's map tiles are
// made as the map makes them (core's mapStack: the same layers, whole or clipped at their footprints), from each
// layer's source through the same fetcher as online (map/tileFetch.ts), so nothing here knows a provider. The layers
// of a tile are drawn into one image and re-encoded, smaller than most providers send them. The terrain's tiles are
// kept as sent (Terrarium PNG: lossless, or the heights break).
//
// Resumable: tiles are written in batches, each its own file in OPFS with its entries in a journal; a build that
// stops (closed tab, lost network) starts again where the journal ends. The last step joins the batches behind a
// PMTiles head (core's encodeArchiveHead) into the pack's two archives, and writes the manifest packStore reads.
import {
  basemap,
  encodeArchiveHead,
  mercatorBox,
  PACK_MAP_ZOOM,
  PACK_TERRAIN_ZOOM,
  packSource,
  packTileLayers,
  packTiles,
  pmTileId,
  PmCompression,
  PmTileType,
  planPack,
  type BBox,
  type PackDetail,
  type StackLayer,
} from '@whitelark/core';
import { clipTile } from '../map/tileMask';
import { terrainTile } from '../map/terrainFetch';
import { fetchTile } from '../map/tileFetch';
import type { PackKind, PackManifest, Progress } from './packStore';
import { fetchPackConditions } from './packWeather';

export type BoxPackRequest = {
  /** The pack's id: lower-case letters, digits and dashes. */
  id: string;
  name: string;
  box: BBox;
  basemap: string;
  detail: PackDetail;
  /** The weather model; none: Auto, picked at the box's centre. */
  model?: string;
};

/** Tiles fetched at once: a few per server, as a map in a browser asks. */
const PARALLEL = 6;
/** Tiles per batch file: what a stopped build may have to fetch again. */
const BATCH = 128;
/** Map tiles: WebP where the browser can write it, else JPEG, or PNG where a tile has a see-through part. */
const QUALITY = 0.82;

type Entry = { tileId: number; batch: number; offset: number; length: number };
type Journal = { request: BoxPackRequest; entries: Record<PackKind, Entry[]>; batches: Record<PackKind, number> };

async function root() {
  const r = await navigator.storage.getDirectory();
  return r.getDirectoryHandle('packs', { create: true });
}

async function readJson<T>(dir: FileSystemDirectoryHandle, name: string): Promise<T | undefined> {
  try {
    return JSON.parse(await (await (await dir.getFileHandle(name)).getFile()).text());
  } catch {
    return undefined;
  }
}

async function writeFile(dir: FileSystemDirectoryHandle, name: string, parts: (Uint8Array | Blob | string)[]) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  for (const p of parts) await w.write(p instanceof Uint8Array ? new Uint8Array(p) : p);
  await w.close();
}

let webp: Promise<boolean> | undefined;
/** Can this browser write WebP? Safari writes PNG when asked for it. */
function canWebp() {
  if (!webp) {
    const c = new OffscreenCanvas(1, 1);
    c.getContext('2d')!.fillRect(0, 0, 1, 1); // a canvas with no context can't be written at all
    webp = c
      .convertToBlob({ type: 'image/webp' })
      .then((b) => b.type === 'image/webp')
      .catch(() => false);
  }
  return webp;
}

/** A layer's image greyed by its stack's saturation (−1 grey … 0 as drawn), as the map draws it online. */
function saturate(img: ImageBitmap, s: number): OffscreenCanvas | ImageBitmap {
  if (!s) return img;
  const c = new OffscreenCanvas(img.width, img.height),
    ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height),
    p = d.data,
    k = Math.max(0, 1 + s);
  for (let i = 0; i < p.length; i += 4) {
    const l = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
    p[i] = l + (p[i] - l) * k;
    p[i + 1] = l + (p[i + 1] - l) * k;
    p[i + 2] = l + (p[i + 2] - l) * k;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

/**
 * One map tile as the map shows it: its layers bottom first, each whole or clipped at its footprint, drawn into one
 * image and encoded. Undefined where no layer has a tile (blank offline).
 */
export async function mapTile(
  layers: { layer: StackLayer; place: 'whole' | 'clip' }[],
  z: number,
  x: number,
  y: number,
  signal: AbortSignal,
): Promise<Uint8Array | undefined> {
  const box = mercatorBox(z, x, y);
  const images = await Promise.all(
    layers.map(async ({ layer, place }) => {
      const data = await fetchTile(packSource(layer), z, x, y, signal);
      if (!data) return undefined;
      const img = place === 'clip' ? await clipTile(data, layer.area!, box) : await createImageBitmap(new Blob([data]));
      return saturate(img, layer.saturation);
    }),
  );
  const drawn = images.filter((i) => !!i);
  if (!drawn.length) return undefined;
  const size = Math.max(...drawn.map((i) => i.width)); // a hidpi map's tiles are 512 px: kept sharp
  const c = new OffscreenCanvas(size, size),
    ctx = c.getContext('2d')!;
  for (const i of drawn) ctx.drawImage(i, 0, 0, size, size);
  let type = 'image/webp';
  if (!(await canWebp())) {
    // JPEG has no see-through: a tile clipped at a footprint with nothing under it is PNG.
    const a = ctx.getImageData(0, 0, size, size).data;
    let opaque = true;
    for (let i = 3; i < a.length; i += 4)
      if (a[i] < 255) {
        opaque = false;
        break;
      }
    type = opaque ? 'image/jpeg' : 'image/png';
  }
  return new Uint8Array(await (await c.convertToBlob({ type, quality: QUALITY })).arrayBuffer());
}

/** Tries again twice, after 1 and 4 s, when a server fails for a moment; then the build stops (and resumes later). */
async function withRetries<T>(f: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let i = 0; ; i++)
    try {
      return await f();
    } catch (e) {
      if (signal.aborted || i === 2) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 4 ** i));
    }
}

/** A terrain tile: as its server sends it, or as a PNG (lossless, or the heights break) when it is put together here. */
async function demTile(z: number, x: number, y: number, signal: AbortSignal) {
  const t = await terrainTile(z, x, y, signal);
  if (!t) return undefined;
  if (!(t instanceof ImageBitmap)) return new Uint8Array(t);
  const c = new OffscreenCanvas(t.width, t.height);
  c.getContext('2d')!.drawImage(t, 0, 0);
  t.close();
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

/** The tiles one archive of the pack holds, in fetch order, with how to make each. */
function jobs(r: BoxPackRequest, kind: PackKind) {
  const provider = basemap(r.basemap);
  const out: { tileId: number; make: (s: AbortSignal) => Promise<Uint8Array | undefined> }[] = [];
  if (kind === 'topo')
    for (const { z, x, y } of packTiles(r.box, PACK_MAP_ZOOM[r.detail])) {
      const layers = packTileLayers(provider, z, x, y);
      if (layers.length) out.push({ tileId: pmTileId(z, x, y), make: (s) => mapTile(layers, z, x, y, s) });
    }
  else
    for (const { z, x, y } of packTiles(r.box, PACK_TERRAIN_ZOOM))
      out.push({ tileId: pmTileId(z, x, y), make: (s) => demTile(z, x, y, s) });
  return out;
}

const fileName = (id: string, kind: PackKind) => `${id}.${kind}.pmtiles`;
const batchName = (id: string, kind: PackKind, n: number) => `${id}.${kind}.${n}.part`;
const journalName = (id: string) => `${id}.build.json`;

/** Packs whose build stopped before the end: resume them with buildBoxPack(journal's request). */
export async function unfinishedBuilds(): Promise<BoxPackRequest[]> {
  const dir = await root(),
    out: BoxPackRequest[] = [];
  for await (const [name] of dir.entries())
    if (name.endsWith('.build.json')) {
      const j = await readJson<Journal>(dir, name);
      if (j) out.push(j.request);
    }
  return out;
}

/**
 * Builds the pack of a box: the map's and the terrain's tiles fetched, the map's re-encoded, written in batches,
 * then joined into the two archives; then the conditions (packWeather.ts), and the manifest last. Starts again where a stopped build of the same id ended.
 */
export async function buildBoxPack(
  r: BoxPackRequest,
  onProgress: (p: Progress & { kind: PackKind | 'weather' }) => void,
  signal: AbortSignal,
): Promise<PackManifest> {
  if (!/^[a-z0-9-]+$/.test(r.id)) throw new Error(`Bad pack id ${r.id}`);
  if (navigator.storage.persist) await navigator.storage.persist();
  const dir = await root();
  const known = await readJson<Journal>(dir, journalName(r.id));
  const journal: Journal =
    known && JSON.stringify(known.request) === JSON.stringify(r)
      ? known
      : { request: r, entries: { topo: [], dem: [] }, batches: { topo: 0, dem: 0 } };
  const plan = planPack(r.box, r);
  const mapWebp = await canWebp();

  for (const kind of ['dem', 'topo'] as PackKind[]) {
    const all = jobs(r, kind);
    const done = new Set(journal.entries[kind].map((e) => e.tileId));
    const left = all.filter((j) => !done.has(j.tileId));
    let loaded = all.length - left.length;
    onProgress({ kind, loaded, total: all.length });
    for (let b = 0; b < left.length; b += BATCH) {
      const part = left.slice(b, b + BATCH);
      const out: (Uint8Array | undefined)[] = new Array(part.length);
      let next = 0;
      await Promise.all(
        Array.from({ length: PARALLEL }, async () => {
          while (next < part.length) {
            const i = next++;
            out[i] = await withRetries(() => part[i].make(signal), signal);
            loaded++;
            onProgress({ kind, loaded, total: all.length });
          }
        }),
      );
      // The batch's file first, then its entries: a batch in the journal is always whole on disk.
      const n = journal.batches[kind]++;
      const bytes: Uint8Array[] = [];
      let offset = 0;
      part.forEach((j, i) => {
        const d = out[i];
        if (!d) return; // no tile there: blank
        journal.entries[kind].push({ tileId: j.tileId, batch: n, offset, length: d.length });
        bytes.push(d);
        offset += d.length;
      });
      await writeFile(dir, batchName(r.id, kind, n), bytes);
      await writeFile(dir, journalName(r.id), [JSON.stringify(journal)]);
    }
  }

  // Join each archive's batches behind its head.
  const files = {} as PackManifest['files'];
  for (const kind of ['topo', 'dem'] as PackKind[]) {
    const starts: number[] = [];
    const batches: File[] = [];
    let at = 0;
    for (let n = 0; n < journal.batches[kind]; n++) {
      const f = await (await dir.getFileHandle(batchName(r.id, kind, n))).getFile();
      starts.push(at);
      batches.push(f);
      at += f.size;
    }
    const entries = journal.entries[kind];
    const head = encodeArchiveHead({
      tiles: entries.map((e) => ({ tileId: e.tileId, offset: starts[e.batch] + e.offset, length: e.length })),
      tileDataLength: at,
      tileContents: entries.length,
      metadata: { name: r.name, attribution: kind === 'topo' ? plan.map.credits.join(' · ') : plan.terrain.credit },
      internalCompression: PmCompression.None,
      compress: (b) => b,
      tileCompression: PmCompression.None,
      // A map tile is WebP, or JPEG or PNG where the browser can't write WebP (the map reads either).
      tileType: kind === 'dem' ? PmTileType.Png : mapWebp ? PmTileType.Webp : PmTileType.Unknown,
      bounds: { minLon: r.box.west, minLat: r.box.south, maxLon: r.box.east, maxLat: r.box.north },
      clustered: false,
    });
    await writeFile(dir, fileName(r.id, kind), [head, ...batches]);
    files[kind] = { path: fileName(r.id, kind), bytes: head.length + at, zoomBytes: {} };
  }
  const manifest: PackManifest = {
    id: r.id,
    name: r.name,
    bbox: r.box,
    builtAt: new Date().toISOString(),
    files,
    zooms: { topo: [8, PACK_MAP_ZOOM[r.detail]], dem: [8, PACK_TERRAIN_ZOOM] },
    attribution: { topo: plan.map.credits.join(' · '), dem: plan.terrain.credit },
    hillshade: basemap(r.basemap).hillshade,
    imagery: basemap(r.basemap).kind === 'satellite',
    detail: r.detail,
    weather: await fetchPackConditions(r.id, r.box, r.model, (p) => onProgress({ ...p, kind: 'weather' }), signal),
  };
  await writeFile(dir, `${r.id}.pack.json`, [JSON.stringify(manifest)]);
  for (const kind of ['topo', 'dem'] as PackKind[])
    for (let n = 0; n < journal.batches[kind]; n++) await dir.removeEntry(batchName(r.id, kind, n));
  await dir.removeEntry(journalName(r.id));
  return manifest;
}
