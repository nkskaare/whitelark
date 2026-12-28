// Client-side port for offline area packs (large PMTiles files). Packs are built on the device from a box
// (packBuild.ts); the maintainer's prebuilt packs are no longer offered, though one already installed still opens.
// Browser implementation: Origin Private File System (OPFS).
// On phones a Capacitor Filesystem implementation replaces it behind the same interface.
import { FileSource, PMTiles } from 'pmtiles';
import type { BBox } from '@whitelark/core';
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
  /** Its map is imagery (absent in older packs: taken to be, where it has no hillshade). */
  imagery?: boolean;
  /** Set on installed packs: the detail level that was downloaded. */
  detail?: DetailId;
  /** A pack of a box built on the device: its conditions (data/packWeather.ts), in the folder `<id>.conditions`. */
  weather?: PackWeather;
};

export type DetailId = 'overview' | 'standard' | 'detailed';
const KINDS: PackKind[] = ['topo', 'dem'];
export const packBytes = (m: PackManifest) => KINDS.reduce((s, k) => s + m.files[k].bytes, 0);

export type OpenPack = { manifest: PackManifest; archives: Record<PackKind, PMTiles> };

export type Progress = { loaded: number; total: number };

export interface PackStore {
  installed(): Promise<PackManifest[]>;
  remove(id: string): Promise<void>;
  open(id: string): Promise<OpenPack>;
}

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
