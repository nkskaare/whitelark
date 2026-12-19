// A region's core file: its avalanche forecast regions and forecasts, and the last week's field observations, from
// the sources the region prefers (the source registry; for Norway Varsom and Regobs, about 150 KB gzipped in
// December), so every device gets all of it. Each version gets its own path (core/<region>/<time>/core.json.gz), so
// caches may keep it; the manifest points to the latest of each region.
import { asBuffer, compression } from '../shared/compression';
import { regionAt, type CorePart, type Region } from '@whitelark/core';
import { avalancheSources, observationSources } from '@whitelark/adapters';
import type { ObjectStore } from '../shared/store';
/** A core file never changes: caches may keep it for good. */
const IMMUTABLE = 'public, max-age=31536000, immutable';

export type CoreInfo = {
  path: string;
  generatedAt: string;
  errors: { source: string; message: string }[];
  bytes: number;
};

const stamp = (iso: string) => iso.slice(0, 16).replace(/[-:]/g, '');

export async function buildCore(store: ObjectStore, region: Region): Promise<CoreInfo | undefined> {
  // The region's first avalanche service and observation source (none yet for some regions: then an empty part).
  const [avalanche] = avalancheSources({}, region.prefer.avalanche ?? []);
  const [observations] = observationSources({ regobsMax: 2000 }, region.prefer.observations ?? []);
  if (!avalanche && !observations) return undefined;
  const box = region.bbox;
  const errors: CoreInfo['errors'] = [];
  const attempt = async <T>(source: string, fn: () => Promise<T>, fallback: T) => {
    try {
      return await fn();
    } catch (e) {
      errors.push({ source, message: e instanceof Error ? e.message : String(e) });
      return fallback;
    }
  };
  const today = new Date(),
    dayAfter = new Date(today.getTime() + 2 * 86400e3),
    weekAgo = new Date(today.getTime() - 7 * 86400e3);
  const regions = avalanche ? await attempt(`${avalanche.id}:regions`, () => avalanche.regions(box), []) : [];
  if (avalanche && !regions.length) {
    console.warn(`  ✗ core: no regions (${errors.map((e) => e.message).join('; ')}); keeping the last one`);
    return undefined;
  }
  const [forecasts, obs] = await Promise.all([
    avalanche
      ? attempt(
          `${avalanche.id}:forecasts`,
          () =>
            avalanche.forecasts(
              regions.map((r) => r.id),
              today,
              dayAfter,
            ),
          [],
        )
      : [],
    observations ? attempt(observations.id, () => observations.search(box, weekAgo), []) : [],
  ]);
  // Only the region's own observations (and those in no region): a box also takes in its neighbours'.
  const own = obs.filter((o) => {
    const r = regionAt(o.position).id;
    return r === region.id || r === 'world';
  });
  const core: CorePart = { regions, forecasts, observations: own.sort((a, b) => b.time.localeCompare(a.time)) };
  const json = JSON.stringify(core, (_k, v) => (typeof v === 'number' && Number.isNaN(v) ? null : v));
  const file = asBuffer(await compression.compress(new TextEncoder().encode(json)));
  const generatedAt = new Date().toISOString();
  const path = `core/${region.id}/${stamp(generatedAt)}/core.json.gz`;
  await store.put(path, file, {
    contentType: 'application/json',
    encoding: compression.encoding,
    cacheControl: IMMUTABLE,
  });
  console.log(
    `  ✓ core ${region.id}: ${regions.length} regions, ${forecasts.length} forecasts, ${own.length} observations, ${(file.length / 1024).toFixed(0)} KB`,
  );
  return { path, generatedAt, errors, bytes: file.length };
}

/** Keep a region's newest `keep` core files; drop the files from before regions (core/<time>/). */
export async function pruneCore(store: ObjectStore, regionId: string, keep = 48) {
  const all = (await store.children(`core/${regionId}/`)).sort().reverse();
  for (const old of all.slice(keep)) await store.deletePrefix(`core/${regionId}/${old}/`);
  for (const flat of (await store.children('core/')).filter((c) => /^\d{8}T/.test(c)))
    await store.deletePrefix(`core/${flat}/`);
}
