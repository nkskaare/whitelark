// Client-side port for offline area packs (large PMTiles files).
// Browser implementation: Origin Private File System (OPFS).
// On phones a Capacitor Filesystem implementation replaces it behind the same interface.
import { FileSource, PMTiles } from 'pmtiles';
import type { BBox } from '@whitelark/core';
import { DATA_BASE } from './base';
import type { PackWeather } from './packWeather';

export type PackKind = 'topo' | 'dem';

export type PackManifest = {
  id: string;
  name: string;
  bbox: BBox;
  builtAt: string;
  /** zoomBytes: bytes to download for every tile up to that zoom (tiles are stored zoom by zoom). */
  files: Record<PackKind, { path: string; bytes: number; zoomBytes: Record<string, number> }>;
  zooms: Record<PackKind, [number, number]>;
  /** Credits for the map and the terrain (absent in older packs: Kartverket's). */
  attribution?: Record<PackKind, string>;
  /** Draw our relief shading over the pack's map (absent: yes). swisstopo's map has its own. */
  hillshade?: boolean;
  /** Set on installed packs: the detail level that was downloaded. */
  detail?: DetailId;
  /** A pack of a box built on the device: its conditions (data/packWeather.ts), in the folder `<id>.conditions`. */
  weather?: PackWeather;
};

export type DetailId = 'overview' | 'standard' | 'detailed';
export type DetailLevel = { id: DetailId; label: string; hint: string; maxZoom: Record<PackKind, number> };

/** The terrain's cell size at a pack's finest terrain zoom (Norway's packs z13: 10 m; Switzerland's z14: about 6 m). */
const TERRAIN_AT: Record<number, string> = { 12: '~20 m', 13: '10 m', 14: '~6 m' };

/** The detail level's line for this pack: its terrain as the pack has it. */
export const detailHint = (m: PackManifest, level: DetailLevel) =>
  level.hint.replace(/terrain .*$/, `terrain ${TERRAIN_AT[Math.min(level.maxZoom.dem, m.zooms.dem[1])] ?? ''}`);

// Map zoom → scale at 61°N: z13 ≈ 1:70 000, z14 ≈ 1:35 000, z15 ≈ 1:17 000. Terrain z12 ≈ 19 m, z13 ≈ 9 m.
export const DETAIL_LEVELS: DetailLevel[] = [
  { id: 'overview', label: 'Overview', hint: 'map to ~1:70 000, terrain ~20 m', maxZoom: { topo: 13, dem: 12 } },
  { id: 'standard', label: 'Standard', hint: 'map to ~1:35 000, terrain 10 m', maxZoom: { topo: 14, dem: 13 } },
  // Terrain z14 only where the pack has it (Switzerland: about 6 m); Norway's packs stop at z13.
  { id: 'detailed', label: 'Detailed', hint: 'map to ~1:17 000, terrain 10 m', maxZoom: { topo: 15, dem: 14 } },
];

const KINDS: PackKind[] = ['topo', 'dem'];

/** The manifest of a pack cut down to a detail level: lower max zooms, and how many bytes of each file to fetch. */
export function atDetail(m: PackManifest, level: DetailLevel): PackManifest {
  const files = { ...m.files };
  const zooms = { ...m.zooms };
  for (const k of KINDS) {
    const z = Math.min(level.maxZoom[k], m.zooms[k][1]);
    zooms[k] = [m.zooms[k][0], z];
    files[k] = { ...m.files[k], bytes: m.files[k].zoomBytes?.[z] ?? m.files[k].bytes };
  }
  return { ...m, files, zooms, detail: level.id };
}

export const packBytes = (m: PackManifest) => KINDS.reduce((s, k) => s + m.files[k].bytes, 0);

export type OpenPack = { manifest: PackManifest; archives: Record<PackKind, PMTiles> };

export type Progress = { loaded: number; total: number };

export interface PackStore {
  /** Packs that can be downloaded. Needs network. */
  available(): Promise<PackManifest[]>;
  installed(): Promise<PackManifest[]>;
  /** Downloads only the part of each file needed for the detail level. */
  install(m: PackManifest, level: DetailLevel, onProgress: (p: Progress) => void): Promise<void>;
  remove(id: string): Promise<void>;
  open(id: string): Promise<OpenPack>;
}

const PACK_BASE = `${DATA_BASE}/packs`;

async function root() {
  const r = await navigator.storage.getDirectory();
  return r.getDirectoryHandle('packs', { create: true });
}

async function exists(dir: FileSystemDirectoryHandle, name: string) {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

export const opfsPackStore: PackStore = {
  async available() {
    const res = await fetch(`${PACK_BASE}/index.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`pack index ${res.status}`);
    return res.json();
  },

  async installed() {
    const dir = await root();
    const out: PackManifest[] = [];
    for await (const [name, handle] of dir.entries()) {
      if (!name.endsWith('.pack.json') || handle.kind !== 'file') continue;
      const m: PackManifest = JSON.parse(await (await (handle as FileSystemFileHandle).getFile()).text());
      // Only count it if every file finished downloading.
      if ((await Promise.all(Object.values(m.files).map((f) => exists(dir, f.path)))).every(Boolean)) out.push(m);
    }
    return out;
  },

  async install(full, level, onProgress) {
    if (navigator.storage.persist) await navigator.storage.persist(); // ask the browser not to evict
    const m = atDetail(full, level);
    const dir = await root();
    const total = packBytes(m);
    let loaded = 0;
    for (const f of Object.values(m.files)) {
      // The tiles up to a zoom are a prefix of the file (header and directories come first), so a range
      // request gets a smaller, still valid archive. Its directory still lists the higher zooms, but the
      // map never asks for them because the local manifest's max zoom is lower.
      const res = await fetch(`${PACK_BASE}/${f.path}`, { headers: { Range: `bytes=0-${f.bytes - 1}` } });
      if (!res.ok || !res.body) throw new Error(`${f.path}: ${res.status}`);
      let left = f.bytes; // if the server ignores Range (200), stop after the prefix anyway
      // Write to a temp name, rename on success, so a cut connection never leaves a half file "installed".
      const tmp = await dir.getFileHandle(`${f.path}.part`, { create: true });
      const w = await tmp.createWritable();
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = value.byteLength > left ? value.subarray(0, left) : value;
        await w.write(chunk);
        left -= chunk.byteLength;
        loaded += chunk.byteLength;
        onProgress({ loaded, total });
        if (left === 0) {
          await reader.cancel();
          break;
        }
      }
      if (left > 0) throw new Error(`${f.path}: connection ended early`);
      await w.close();
      const final = await dir.getFileHandle(f.path, { create: true });
      const fw = await final.createWritable();
      await fw.write(await tmp.getFile());
      await fw.close();
      await dir.removeEntry(`${f.path}.part`);
    }
    const mh = await dir.getFileHandle(`${m.id}.pack.json`, { create: true });
    const mw = await mh.createWritable();
    await mw.write(JSON.stringify(m));
    await mw.close();
  },

  async remove(id) {
    const dir = await root();
    for await (const [name] of dir.entries())
      if (name.startsWith(`${id}.`)) await dir.removeEntry(name, { recursive: true }); // the conditions are a folder
  },

  async open(id) {
    const dir = await root();
    const manifest: PackManifest = JSON.parse(
      await (await (await dir.getFileHandle(`${id}.pack.json`)).getFile()).text(),
    );
    const archive = async (k: PackKind) =>
      new PMTiles(new FileSource(await (await dir.getFileHandle(manifest.files[k].path)).getFile()));
    return { manifest, archives: { topo: await archive('topo'), dem: await archive('dem') } };
  },
};
