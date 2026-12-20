// The conditions an offline pack holds (docs/PLAN-packs.md, step 3): the files the app reads online, at the same paths
// under the conditions API, for the pack's box only (core's packConditions), and the stations in the box with their
// last three days. Kept in OPFS next to the pack's map, one file per path, packed (gzip) as the service sends them.
// "Update weather" fetches the latest run again: files already held are kept (a path never changes its content), the
// manifest is written last, and files it no longer lists are removed after.
import {
  packConditions,
  stationsInBox,
  type BBox,
  type ConditionsManifest,
  type Station,
  type StationList,
} from '@whitelark/core';
import { compression } from './compression';
import { CONDITIONS_API } from './conditions';
import type { PackManifest, Progress } from './packStore';

/** What a pack's weather is: the model and run, how far it reaches, when it was fetched. */
export type PackWeather = {
  /** The model picked for the pack; none: Auto (picked again at each update). */
  choice?: string;
  model: string;
  aloft?: string;
  run: string;
  until: string;
  fetchedAt: string;
  files: number;
  bytes: number;
  stations: number;
};

/** Hours of each station's values a pack keeps. */
const STATION_HOURS = 72;
const PARALLEL = 6;
/** The pack's manifest of the conditions, among its files. */
export const PACK_CONDITIONS_MANIFEST = 'manifest.json';

/** The folder of a pack's conditions, in the packs folder. */
export const conditionsDirName = (id: string) => `${id}.conditions`;
/** A path under the conditions API as a file name (OPFS names hold no "/"). */
export const conditionsFileName = (path: string) => encodeURIComponent(path);

async function packsDir() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle('packs', { create: true });
}

async function write(dir: FileSystemDirectoryHandle, name: string, bytes: Uint8Array) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(new Uint8Array(bytes));
  await w.close();
}

/** Bytes packed, as the service sends them; the browser has often unpacked them already (Content-Encoding). */
const packed = async (b: Uint8Array) => (compression.detect(b) ? b : compression.compress(b));
const json = (v: unknown) => packed(new TextEncoder().encode(JSON.stringify(v)));

async function get(path: string, signal: AbortSignal): Promise<Uint8Array | undefined> {
  const res = await fetch(`${CONDITIONS_API}/${path}`, { signal, cache: 'no-cache' });
  if (res.status === 404) return undefined; // not built there (sea, past the model's edge): blank in the pack
  if (!res.ok) throw new Error(`${res.status} for ${path}`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Fetches a pack's conditions into its folder: the latest manifest's files for the box (one model, `choice` or Auto),
 * then the stations in the box. Files already held are not fetched again.
 */
export async function fetchPackConditions(
  id: string,
  box: BBox,
  choice: string | undefined,
  onProgress: (p: Progress) => void,
  signal: AbortSignal,
): Promise<PackWeather> {
  const m: ConditionsManifest = await (
    await fetch(`${CONDITIONS_API}/manifest.json`, { cache: 'no-cache', signal })
  ).json();
  const c = packConditions(m, box, choice);
  const dir = await (await packsDir()).getDirectoryHandle(conditionsDirName(id), { create: true });
  const held = new Set<string>();
  for await (const [name] of dir.entries()) held.add(name);
  const keep = new Set<string>([PACK_CONDITIONS_MANIFEST]);

  // The stations in the box: the list, their latest values and each one's last days, at the paths the app asks.
  const list: StationList | undefined = await fetch(`${CONDITIONS_API}/stations`, { signal })
    .then((r) => (r.ok ? r.json() : undefined))
    .catch(() => undefined);
  const stations: Station[] = list ? stationsInBox(list.stations, box) : [];
  const stationPaths = stations.map((s) => `stations/${s.id}?hours=${STATION_HOURS}`);

  const todo = [...c.paths, ...stationPaths];
  let loaded = 0,
    bytes = 0,
    next = 0;
  onProgress({ loaded, total: todo.length });
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (next < todo.length) {
        const path = todo[next++],
          name = conditionsFileName(path);
        if (held.has(name)) keep.add(name);
        else {
          const b = await get(path, signal);
          if (b) {
            const p = await packed(b);
            await write(dir, name, p);
            keep.add(name);
            bytes += p.length;
          }
        }
        onProgress({ loaded: ++loaded, total: todo.length });
      }
    }),
  );
  if (list) {
    const ids = new Set(stations.map((s) => s.id));
    await write(dir, conditionsFileName('stations'), await json({ ...list, stations }));
    keep.add(conditionsFileName('stations'));
    const latest = await fetch(`${CONDITIONS_API}/stations/latest`, { signal, cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : undefined))
      .catch(() => undefined);
    if (latest) {
      const mine = Object.fromEntries(Object.entries(latest).filter(([sid]) => ids.has(sid)));
      await write(dir, conditionsFileName('stations/latest'), await json(mine));
      keep.add(conditionsFileName('stations/latest'));
    }
  }
  // The manifest last: until it is written, the pack's last one (and its files) stand.
  await write(dir, PACK_CONDITIONS_MANIFEST, await json(c.manifest));
  for (const name of held) if (!keep.has(name)) await dir.removeEntry(name);
  let total = 0;
  for await (const [, h] of dir.entries()) total += (await (h as FileSystemFileHandle).getFile()).size;
  return {
    choice,
    model: c.model,
    aloft: c.aloft,
    run: c.manifest.models[c.model].run,
    until: c.until,
    fetchedAt: new Date().toISOString(),
    files: keep.size,
    bytes: total || bytes,
    stations: stations.length,
  };
}

/** Fetches a pack's weather again (the latest run) and records it in the pack's manifest. */
export async function updatePackWeather(
  m: PackManifest,
  onProgress: (p: Progress) => void,
  signal: AbortSignal,
): Promise<PackManifest> {
  const weather = await fetchPackConditions(m.id, m.bbox, m.weather?.choice, onProgress, signal);
  const next = { ...m, weather };
  const w = await (await (await packsDir()).getFileHandle(`${m.id}.pack.json`, { create: true })).createWritable();
  await w.write(JSON.stringify(next));
  await w.close();
  return next;
}
