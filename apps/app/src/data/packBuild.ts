// Building an offline pack of a box on the device (docs/PLAN-packs.md, step 2; docs/PLAN-offline-vector.md). Each map
// that shows in the box (core's `packTileLayers`) gets an archive of its own, so pack mode draws them with the same code
// as online. Tiles come from each layer's source through the same fetcher as online (map/tileFetch.ts), so nothing here
// knows a provider. Pictures are re-encoded, smaller than most providers send them; vector tiles are kept as they are,
// packed with gzip; the terrain's are kept as sent (Terrarium PNG: lossless, or the heights break).
//
// A tile that fails stops the build, or the pack would have a hole for as long as it is kept: only a 404 means there is
// none. Resumable: tiles are written in batches, each its own file in OPFS with its entries in a journal; a build that
// stops (closed tab, lost network) starts again where the journal ends. The last step joins the batches behind a
// PMTiles head (core's encodeArchiveHead) into the pack's archives, and writes the manifest packStore reads.
import {
  basemap,
  detailMatters,
  encodeArchiveHead,
  isTileset,
  isVector,
  mercatorBox,
  PACK_MIN_ZOOM,
  PACK_TERRAIN_ZOOM,
  packSets,
  packSource,
  packTileLayers,
  packTiles,
  packZooms,
  pmTileId,
  PmCompression,
  PmTileType,
  stackLayers,
  terrainSourcesIn,
  type BBox,
  type PackDetail,
  type MissingSets,
  type PackTile,
} from '@whitelark/core';
import { cutOut } from '../map/tileMask';
import { terrainTile } from '../map/terrainFetch';
import { ApiDown, askMissing, mapTile } from '../map/tileFetch';
import { compression } from './compression';
import type { PackManifest, PackMap, Progress } from './packStore';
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
/** An archive of the pack: the terrain's (`dem`), or a map's by its base map id. */
type ArchiveId = string;
const DEM = 'dem';
/** How the archives are laid out: a build stopped in another form starts again. */
const FORM = 2;
type Journal = {
  form?: number;
  request: BoxPackRequest;
  archives: Record<ArchiveId, { entries: Entry[]; batches: number }>;
};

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

/** A picture encoded for the pack; undefined when there is nothing to see in it. */
async function encode(img: ImageBitmap): Promise<Uint8Array | undefined> {
  const { width: w, height: h } = img;
  const c = new OffscreenCanvas(w, h),
    ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  img.close();
  const px = ctx.getImageData(0, 0, w, h).data;
  let opaque = true,
    empty = true;
  for (let i = 3; i < px.length && (opaque || empty); i += 4) {
    if (px[i] < 255) opaque = false;
    if (px[i]) empty = false;
  }
  if (empty) return undefined;
  // JPEG has no see-through: such a tile is PNG where the browser can't write WebP.
  const type = (await canWebp()) ? 'image/webp' : opaque ? 'image/jpeg' : 'image/png';
  return new Uint8Array(await (await c.convertToBlob({ type, quality: QUALITY })).arrayBuffer());
}

/** One map's tile as the pack keeps it; undefined where the map has none. */
async function packTile({ layer, cut }: PackTile, z: number, x: number, y: number, signal: AbortSignal) {
  const source = packSource(layer),
    data = await mapTile(source, z, x, y, signal);
  if (!data?.byteLength) return undefined;
  if (isVector(source)) {
    const bytes = new Uint8Array(data);
    return compression.detect(bytes) ? bytes : compression.compress(bytes);
  }
  // Countries our own drawings take are cut out here already: what is left of the picture is small.
  const img = await createImageBitmap(new Blob([data]));
  return encode(cut.length ? cutOut(img, cut, mercatorBox(z, x, y)) : img);
}

/** Tries again twice, after 1 and 4 s (our API: when its pause is over), when a server fails for a moment; then the
 *  build stops (and resumes later). */
async function withRetries<T>(f: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let i = 0; ; i++)
    try {
      return await f();
    } catch (e) {
      if (signal.aborted || i === 2) throw e;
      const pause = e instanceof ApiDown ? e.retryAt - performance.now() + 50 : 0;
      await new Promise((r) => setTimeout(r, Math.max(pause, 1000 * 4 ** i)));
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

type Job = { tileId: number; make: (s: AbortSignal) => Promise<Uint8Array | undefined> };
/** The tiles of each of the pack's archives, in fetch order, with how to make each. */
function jobs(r: BoxPackRequest, missing: MissingSets): Map<ArchiveId, Job[]> {
  const provider = basemap(r.basemap),
    out = new Map<ArchiveId, Job[]>([[DEM, []]]);
  for (const { z, x, y } of packTiles(r.box, PACK_TERRAIN_ZOOM))
    out.get(DEM)!.push({ tileId: pmTileId(z, x, y), make: (s) => demTile(z, x, y, s) });
  const zooms = stackLayers(provider).map((l) => packZooms(l, r.detail));
  for (const { z, x, y } of packTiles(r.box, Math.max(...zooms.map((q) => q[1])), Math.min(...zooms.map((q) => q[0]))))
    for (const t of packTileLayers(provider, r.detail, z, x, y, missing)) {
      const { id } = t.layer.map;
      if (!out.has(id)) out.set(id, []);
      out.get(id)!.push({ tileId: pmTileId(z, x, y), make: (s) => packTile(t, z, x, y, s) });
    }
  return out;
}

const fileName = (id: string, a: ArchiveId) => (a === DEM ? `${id}.dem.pmtiles` : `${id}.map-${a}.pmtiles`);
const batchName = (id: string, a: ArchiveId, n: number) => `${id}.${a}.${n}.part`;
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

/** What a build is fetching. */
export type BuildStage = 'terrain' | 'map' | 'weather';

/**
 * Builds the pack of a box: the terrain's and the maps' tiles fetched and written in batches, then joined into an archive
 * each; then the conditions (packWeather.ts), and the manifest last. Starts again where a stopped build of the same id
 * ended.
 */
export async function buildBoxPack(
  r: BoxPackRequest,
  onProgress: (p: Progress & { stage: BuildStage }) => void,
  signal: AbortSignal,
): Promise<PackManifest> {
  if (!/^[a-z0-9-]+$/.test(r.id)) throw new Error(`Bad pack id ${r.id}`);
  if (navigator.storage.persist) await navigator.storage.persist();
  const dir = await root(),
    provider = basemap(r.basemap);
  const known = await readJson<Journal>(dir, journalName(r.id));
  let journal: Journal = { form: FORM, request: r, archives: {} };
  if (known?.form === FORM && JSON.stringify(known.request) === JSON.stringify(r)) journal = known;
  else {
    const parts: string[] = [];
    for await (const [name] of dir.entries())
      if (name.startsWith(`${r.id}.`) && name.endsWith('.part')) parts.push(name);
    for (const name of parts) await dir.removeEntry(name);
  }

  const gone = new Set<string>();
  for (const d of packSets(provider, r.box))
    if (await withRetries(() => askMissing(d), signal)) gone.add(d.tiles.tileset);
  const all = jobs(r, (s) => gone.has(s.tileset));

  const totals = { terrain: 0, map: 0 },
    loaded = { terrain: 0, map: 0 };
  const stageOf = (a: ArchiveId) => (a === DEM ? 'terrain' : 'map');
  const left = new Map<ArchiveId, Job[]>();
  for (const [a, list] of all) {
    const done = new Set((journal.archives[a] ??= { entries: [], batches: 0 }).entries.map((e) => e.tileId)),
      rest = list.filter((j) => !done.has(j.tileId));
    left.set(a, rest);
    totals[stageOf(a)] += list.length;
    loaded[stageOf(a)] += list.length - rest.length;
  }
  for (const [a, list] of left) {
    const stage = stageOf(a),
      j = journal.archives[a],
      tell = () => onProgress({ stage, loaded: loaded[stage], total: totals[stage] });
    tell();
    for (let b = 0; b < list.length; b += BATCH) {
      const part = list.slice(b, b + BATCH);
      const out: (Uint8Array | undefined)[] = new Array(part.length);
      let next = 0;
      await Promise.all(
        Array.from({ length: PARALLEL }, async () => {
          while (next < part.length) {
            const i = next++;
            try {
              out[i] = await withRetries(() => part[i].make(signal), signal);
            } catch (e) {
              next = part.length; // the build stops: the others fetch no more
              throw e;
            }
            loaded[stage]++;
            tell();
          }
        }),
      );
      // The batch's file first, then its entries: a batch in the journal is always whole on disk.
      const n = j.batches++;
      const bytes: Uint8Array[] = [];
      let offset = 0;
      part.forEach(({ tileId }, i) => {
        const d = out[i];
        if (!d) return; // no tile there: blank
        j.entries.push({ tileId, batch: n, offset, length: d.length });
        bytes.push(d);
        offset += d.length;
      });
      await writeFile(dir, batchName(r.id, a, n), bytes);
      await writeFile(dir, journalName(r.id), [JSON.stringify(journal)]);
    }
  }

  // Join each archive's batches behind its head. Its zooms are those asked for, so the map knows how far to enlarge.
  const demCredit = terrainSourcesIn(r.box, PACK_TERRAIN_ZOOM)
    .map((s) => s.attribution)
    .join(' · ');
  const mapWebp = await canWebp();
  const maps: PackMap[] = [];
  let dem: { path: string; bytes: number } | undefined;
  for (const a of all.keys()) {
    const layer = stackLayers(provider).find((l) => l.map.id === a),
      { entries, batches } = journal.archives[a];
    if (layer && !entries.length) continue; // the map has no tile here after all
    const vector = !!layer && isVector(packSource(layer));
    const starts: number[] = [],
      files: File[] = [];
    let at = 0;
    for (let n = 0; n < batches; n++) {
      const f = await (await dir.getFileHandle(batchName(r.id, a, n))).getFile();
      starts.push(at);
      files.push(f);
      at += f.size;
    }
    const head = encodeArchiveHead({
      tiles: entries.map((e) => ({ tileId: e.tileId, offset: starts[e.batch] + e.offset, length: e.length })),
      tileDataLength: at,
      tileContents: entries.length,
      metadata: { name: r.name, attribution: layer?.map.attribution ?? demCredit },
      internalCompression: PmCompression.None,
      compress: (b) => b,
      tileCompression: vector ? PmCompression.Gzip : PmCompression.None,
      // A picture is WebP, or JPEG or PNG where the browser can't write WebP (the map reads either).
      tileType: vector ? PmTileType.Mvt : a === DEM ? PmTileType.Png : mapWebp ? PmTileType.Webp : PmTileType.Unknown,
      bounds: { minLon: r.box.west, minLat: r.box.south, maxLon: r.box.east, maxLat: r.box.north },
      clustered: false,
    });
    const file = { path: fileName(r.id, a), bytes: head.length + at };
    await writeFile(dir, file.path, [head, ...files]);
    if (!layer) dem = file;
    else
      maps.push({
        ...file,
        map: a,
        zooms: packZooms(layer, r.detail),
        ...(isTileset(layer.tiles) && { tileset: layer.tiles.tileset }),
      });
  }
  const manifest: PackManifest = {
    id: r.id,
    name: r.name,
    bbox: r.box,
    builtAt: new Date().toISOString(),
    basemap: provider.id,
    maps,
    files: { dem: dem! },
    zooms: { dem: [PACK_MIN_ZOOM, PACK_TERRAIN_ZOOM] },
    attribution: { dem: demCredit },
    hillshade: provider.hillshade,
    ...(detailMatters(r.box, { basemap: r.basemap, missing: (s) => gone.has(s.tileset) }) && { detail: r.detail }),
    weather: await fetchPackConditions(r.id, r.box, r.model, (p) => onProgress({ ...p, stage: 'weather' }), signal),
  };
  await writeFile(dir, `${r.id}.pack.json`, [JSON.stringify(manifest)]);
  for (const [a, { batches }] of Object.entries(journal.archives))
    for (let n = 0; n < batches; n++) await dir.removeEntry(batchName(r.id, a, n));
  await dir.removeEntry(journalName(r.id));
  return manifest;
}
