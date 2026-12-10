// The national core file: Varsom's forecast regions and forecasts, and the last week's field observations from
// Regobs, for all of Norway. Small (about 150 KB gzipped in December), so every device gets all of it. Each version
// gets its own path (core/<time>/core.json.gz), so caches may keep it; the manifest points to the latest.
import { gzipSync } from 'node:zlib';
import { NORWAY, type CorePart } from '@snowy/core';
import { avalancheSources, observationSources } from '@snowy/adapters';
import type { ObjectStore } from './store';
import { IMMUTABLE } from './tiles';

export type CoreInfo = { path: string; generatedAt: string; errors: { source: string; message: string }[]; bytes: number };

// From the source registry: Norway's today (Varsom, Regobs). More regions bring a core file each (docs/PLAN-regions.md).
const [avalanche] = avalancheSources();
const [observations] = observationSources({ regobsMax: 2000 });
const stamp = (iso: string) => iso.slice(0, 16).replace(/[-:]/g, '');

export async function buildCore(store: ObjectStore): Promise<CoreInfo | undefined> {
  const errors: CoreInfo['errors'] = [];
  const attempt = async <T,>(source: string, fn: () => Promise<T>, fallback: T) => {
    try {
      return await fn();
    } catch (e) {
      errors.push({ source, message: e instanceof Error ? e.message : String(e) });
      return fallback;
    }
  };
  const today = new Date(), dayAfter = new Date(today.getTime() + 2 * 86400e3), weekAgo = new Date(today.getTime() - 7 * 86400e3);
  const regions = await attempt('varsom:regions', () => avalanche.regions(NORWAY), []);
  if (!regions.length) {
    console.warn(`  ✗ core: no regions (${errors.map((e) => e.message).join('; ')}); keeping the last one`);
    return undefined;
  }
  const [forecasts, obs] = await Promise.all([
    attempt('varsom:forecasts', () => avalanche.forecasts(regions.map((r) => r.id), today, dayAfter), []),
    attempt('regobs', () => observations.search(NORWAY, weekAgo), []),
  ]);
  const core: CorePart = { regions, forecasts, observations: obs.sort((a, b) => b.time.localeCompare(a.time)) };
  const json = JSON.stringify(core, (_k, v) => (typeof v === 'number' && Number.isNaN(v) ? null : v));
  const file = gzipSync(json, { level: 9 });
  const generatedAt = new Date().toISOString();
  const path = `core/${stamp(generatedAt)}/core.json.gz`;
  await store.put(path, file, { contentType: 'application/json', gzip: true, cacheControl: IMMUTABLE });
  console.log(`  ✓ core: ${regions.length} regions, ${forecasts.length} forecasts, ${obs.length} observations, ${(file.length / 1024).toFixed(0)} KB`);
  return { path, generatedAt, errors, bytes: file.length };
}

/** Keep the newest `keep` core files. */
export async function pruneCore(store: ObjectStore, keep = 48) {
  const all = (await store.children('core/')).sort().reverse();
  for (const old of all.slice(keep)) await store.deletePrefix(`core/${old}/`);
}
