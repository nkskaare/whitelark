// Client-side port for offline area packs (large PMTiles files). Packs are built on the device from a box
// (packBuild.ts); the maintainer's prebuilt packs are no longer offered, though one already installed still opens.
// Browser implementation: Origin Private File System (OPFS).
// On phones a Capacitor Filesystem implementation replaces it behind the same interface.
import { FileSource, PMTiles } from 'pmtiles';
import { packDrawable, type BBox } from '@whitelark/core';
import type { MapTiles } from '../map/tileFetch';
import type { PackWeather } from './packWeather';

type PackFile = { path: string; bytes: number };
/** One map of a pack: its tiles as its source has them (vector tiles packed with gzip), in an archive of its own. */
export type PackMap = PackFile & {
  /** The base map it is (core's `basemap`). */
  map: string;
  zooms: [number, number];
  /** One of our tile sets: its name. A set drawn in another way gets a new one. */
  tileset?: string;
};

export type PackManifest = {
  id: string;
  name: string;
  bbox: BBox;
  builtAt: string;
  /** The base map it was made from, and its maps: drawn as online. Absent in packs from before December 2026, whose map
   *  is one picture layer (`topo`). */
  basemap?: string;
  maps?: PackMap[];
  files: { dem: PackFile; topo?: PackFile };
  zooms: { dem: [number, number]; topo?: [number, number] };
  /** Credits for the terrain and, in older packs, the map (absent in the oldest: Kartverket's). */
  attribution?: { dem: string; topo?: string };
  /** Draw our relief shading over the pack's map (absent: yes). swisstopo's map has its own. */
  hillshade?: boolean;
  /** Older packs: is the map imagery (absent in the oldest: taken to be, where it has no hillshade). */
  imagery?: boolean;
  /** The detail level it was made at; none where it makes no difference (only maps we draw ourselves). */
  detail?: DetailId;
  /** A pack of a box built on the device: its conditions (data/packWeather.ts), in the folder `<id>.conditions`. */
  weather?: PackWeather;
};

export type DetailId = 'overview' | 'standard' | 'detailed';
const filesOf = (m: PackManifest): PackFile[] => [...Object.values(m.files), ...(m.maps ?? [])];
export const packBytes = (m: PackManifest) => filesOf(m).reduce((s, f) => s + f.bytes, 0);
/** Has the app's map changed so that it can't draw all of the pack's any more? Then the pack must be made again. */
export const packOutdated = (m: PackManifest) => !!m.maps && !packDrawable(m.basemap!, m.maps);

/** `archives.topo`: an older pack's picture layer. `maps`: the others', by base map. */
export type OpenPack = {
  manifest: PackManifest;
  archives: { dem: PMTiles; topo?: PMTiles };
  maps: Map<string, PMTiles>;
};

/** The base map's tiles from an open pack, never from the network. */
export function packMapTiles(p: OpenPack): MapTiles {
  const sets = new Set(p.manifest.maps?.map((m) => m.tileset));
  return {
    tile: async (l, z, x, y, signal) => (await p.maps.get(l.map.id)?.getZxy(z, x, y, signal))?.data,
    missing: async (d) => !sets.has(d.tiles.tileset),
  };
}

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
      if ((await Promise.all(filesOf(m).map((f) => exists(dir, f.path)))).every(Boolean)) out.push(m);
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
    const archive = async (f: PackFile) =>
      new PMTiles(new FileSource(await (await dir.getFileHandle(f.path)).getFile()));
    const { dem, topo } = manifest.files;
    return {
      manifest,
      archives: { dem: await archive(dem), ...(topo && { topo: await archive(topo) }) },
      maps: new Map(await Promise.all((manifest.maps ?? []).map(async (m) => [m.map, await archive(m)] as const))),
    };
  },
};
