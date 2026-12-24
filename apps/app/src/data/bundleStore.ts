// Client-side port for condition bundles: network first, the kept copy when offline.
// A bundle comes in parts (core + one per weather model + one per daily product); the user picks which parts to
// download and keep. POC uses the browser Cache API; on phones this becomes SQLite behind the same interface.
import {
  unpack,
  type AreaBundle,
  type BundleIndex,
  type BundlePart,
  type CorePart,
  type DailyGrid,
  type WeatherGrid,
} from '@whitelark/core';
import { DATA_BASE } from './base';
import { compression } from './compression';
import { requestFailed } from '../log/log';

export type LoadedBundle = {
  bundle: AreaBundle;
  from: 'network' | 'offline-copy';
  index: BundleIndex;
  /** Part ids in this bundle (and kept offline). */
  kept: string[];
};

export interface BundleStore {
  load(areaId: string, skip: ReadonlySet<string>): Promise<LoadedBundle>;
}

const CACHE = 'whitelark-bundles-v3';
const SKIP_KEY = 'whitelark.parts.skip';

/** Parts the user chose not to keep. Stored as the skipped ids, so parts added later default to on. */
export const loadSkipped = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(SKIP_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
};
export const saveSkipped = (s: ReadonlySet<string>) => localStorage.setItem(SKIP_KEY, JSON.stringify([...s]));

/** A part can be dropped unless it is core or the last weather model (the time slider needs one). */
export function canSkip(index: BundleIndex, skip: ReadonlySet<string>, id: string): boolean {
  const part = index.parts.find((p) => p.id === id);
  if (!part || part.kind === 'core') return false;
  if (part.kind !== 'weather' || skip.has(id)) return true;
  return index.parts.some((p) => p.kind === 'weather' && p.id !== id && !skip.has(p.id));
}

/**
 * Parts are packed JSON (data/compression.ts, gzip: ~5x smaller). Some servers send them with Content-Encoding, so
 * the browser has already unpacked them; others don't. `unpack` looks at the bytes instead of trusting headers.
 */
async function readJson<T>(res: Response): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await unpack(compression, new Uint8Array(await res.arrayBuffer()))));
}

function assemble(index: BundleIndex, parts: Map<BundlePart, unknown>): AreaBundle {
  const of = <T>(kind: BundlePart['kind']) => [...parts].filter(([p]) => p.kind === kind).map(([, d]) => d as T);
  const core = of<CorePart>('core')[0];
  if (!core) throw new Error('core part missing');
  return {
    version: 1,
    generatedAt: index.generatedAt,
    area: index.area,
    errors: index.errors,
    ...core,
    weather: of<WeatherGrid>('weather'),
    daily: of<DailyGrid>('daily'),
  };
}

export const cacheApiBundleStore: BundleStore = {
  async load(areaId, skip) {
    const base = `${DATA_BASE}/data/${areaId}`;
    const cache = await caches.open(CACHE);
    const wanted = (i: BundleIndex) => i.parts.filter((p) => p.kind === 'core' || !skip.has(p.id));
    try {
      const res = await fetch(`${base}/index.json`, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`${res.status}`);
      const index: BundleIndex = await res.clone().json();
      const parts = new Map<BundlePart, unknown>();
      await Promise.all(
        wanted(index).map(async (p) => {
          const url = `${base}/${p.file}`;
          const r = await fetch(url, { cache: 'no-cache' });
          if (!r.ok) throw new Error(`${p.id}: ${r.status}`);
          await cache.put(url, r.clone());
          parts.set(p, await readJson(r));
        }),
      );
      // Only now that every part is in: the new index, and drop what is no longer kept or no longer exists.
      await cache.put(`${base}/index.json`, res);
      const abs = (u: string) => new URL(u, location.href).href;
      const keep = new Set([abs(`${base}/index.json`), ...[...parts.keys()].map((p) => abs(`${base}/${p.file}`))]);
      for (const req of await cache.keys())
        if (req.url.includes(`/data/${areaId}/`) && !keep.has(req.url)) await cache.delete(req);
      return { bundle: assemble(index, parts), from: 'network', index, kept: [...parts.keys()].map((p) => p.id) };
    } catch (e) {
      requestFailed('area data did not load, looking for the saved copy', { err: e });
      const hit = await cache.match(`${base}/index.json`);
      if (!hit) throw new Error(`No data for ${areaId}: offline and no saved copy (${e})`);
      const index: BundleIndex = await hit.json();
      const parts = new Map<BundlePart, unknown>();
      for (const p of wanted(index)) {
        const r = await cache.match(`${base}/${p.file}`);
        if (r) parts.set(p, await readJson(r));
      }
      return { bundle: assemble(index, parts), from: 'offline-copy', index, kept: [...parts.keys()].map((p) => p.id) };
    }
  },
};
