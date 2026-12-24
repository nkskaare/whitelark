// The core files: avalanche forecast regions and forecasts, and the last week's field observations, one file per part
// (docs/PLAN-footprints.md, decision B). A part is an avalanche service (varsom, slf), an EAWS member (AT-07, IT-32-BZ:
// the adapter's `partOf`) or an observation source (regobs). Each is small (Varsom's about 100 KB gzipped in December),
// and the manifest gives each its box, so the app loads only the parts near the map. Each version gets its own path
// (core/<part>/<time>/core.json.gz), so caches may keep it; the manifest points to the latest of each part.
import {
  countryAt,
  sourcesIn,
  type BBox,
  type BuiltCountry,
  type CoreEntry,
  type CorePart,
  type ForecastRegion,
} from '@whitelark/core';
import { avalancheSources, observationSources } from '@whitelark/adapters';
import { asBuffer, compression } from '../shared/compression';
import { around } from '../shared/config';
import type { ObjectStore } from '../shared/store';
import { log } from '../shared/log';
/** A core file never changes: caches may keep it for good. */
const IMMUTABLE = 'public, max-age=31536000, immutable';

/** A source to make core files from, over the built countries where it is the first of its port. */
export type CoreJob = { source: string; port: 'avalanche' | 'observations'; countries: BuiltCountry[] };

/** Each avalanche service and observation source that is the first of its port in some built country, with those. */
export function coreJobs(countries: BuiltCountry[]): CoreJob[] {
  const jobs: CoreJob[] = [];
  for (const port of ['avalanche', 'observations'] as const)
    for (const c of countries) {
      const s = sourcesIn(port, c)[0];
      if (!s) continue;
      const job = jobs.find((j) => j.source === s.id);
      if (job) job.countries.push(c);
      else jobs.push({ source: s.id, port, countries: [c] });
    }
  return jobs;
}

/** The box around a region's outline. */
const regionBox = (r: ForecastRegion): BBox => ({
  south: Math.min(...r.polygon.map((q) => q[1])),
  north: Math.max(...r.polygon.map((q) => q[1])),
  west: Math.min(...r.polygon.map((q) => q[0])),
  east: Math.max(...r.polygon.map((q) => q[0])),
});

/** Regions and their forecasts by part, in the order the parts first come; each part with the box of its regions. */
export function splitParts(
  core: Pick<CorePart, 'regions' | 'forecasts'>,
  partOf: (regionId: string) => string,
): { part: string; box: BBox; core: CorePart }[] {
  const parts = new Map<string, CorePart>();
  for (const r of core.regions) {
    const p = partOf(r.id);
    if (!parts.has(p)) parts.set(p, { regions: [], forecasts: [], observations: [] });
    parts.get(p)!.regions.push(r);
  }
  for (const f of core.forecasts) parts.get(partOf(f.regionId))?.forecasts.push(f);
  return [...parts].map(([part, c]) => ({ part, box: around(c.regions.map(regionBox))!, core: c }));
}

const stamp = (iso: string) => iso.slice(0, 16).replace(/[-:]/g, '');

async function write(store: ObjectStore, part: string, core: CorePart, box: BBox, source: string) {
  const json = JSON.stringify(core, (_k, v) => (typeof v === 'number' && Number.isNaN(v) ? null : v));
  const file = asBuffer(await compression.compress(new TextEncoder().encode(json)));
  const generatedAt = new Date().toISOString();
  const path = `core/${part}/${stamp(generatedAt)}/core.json.gz`;
  await store.put(path, file, {
    contentType: 'application/json',
    encoding: compression.encoding,
    cacheControl: IMMUTABLE,
  });
  log.info('core built', {
    part,
    source,
    bytes: file.length,
    reason: `${core.regions.length} regions, ${core.forecasts.length} forecasts, ${core.observations.length} observations`,
  });
  return { path, generatedAt, box, source } satisfies CoreEntry;
}

/**
 * A source's core files, by part; none when it gave nothing (the last ones are kept). Forecasts from today to the day
 * after tomorrow; observations from the last week, only those in its countries (and in none of ours: a box also takes
 * in the neighbours).
 */
export async function buildCores(store: ObjectStore, job: CoreJob): Promise<Record<string, CoreEntry> | undefined> {
  const today = new Date(),
    dayAfter = new Date(today.getTime() + 2 * 86400e3),
    weekAgo = new Date(today.getTime() - 7 * 86400e3);
  const out: Record<string, CoreEntry> = {};
  if (job.port === 'avalanche') {
    const [a] = avalancheSources({}, [job.source]);
    if (!a) return undefined;
    const regions = await a.regions(around(job.countries.map((c) => c.bbox))!);
    if (!regions.length) {
      log.warn('core has no regions, keeping the last ones', { source: job.source });
      return undefined;
    }
    const forecasts = await a.forecasts(
      regions.map((r) => r.id),
      today,
      dayAfter,
    );
    const partOf = a.partOf ? (id: string) => a.partOf!(id) : () => a.id;
    for (const p of splitParts({ regions, forecasts }, partOf))
      out[p.part] = await write(store, p.part, p.core, p.box, job.source);
    return out;
  }
  const [o] = observationSources({ regobsMax: 2000 }, [job.source]);
  if (!o) return undefined;
  const own = new Set(job.countries.map((c) => c.id));
  const found = (await Promise.all(job.countries.map((c) => o.search(c.bbox, weekAgo)))).flat();
  const observations = [...new Map(found.map((x) => [x.id, x])).values()]
    .filter((x) => {
      const c = countryAt(x.position);
      return c === undefined || own.has(c);
    })
    .sort((a, b) => b.time.localeCompare(a.time));
  const box = around(job.countries.map((c) => c.bbox))!;
  out[job.source] = await write(store, job.source, { regions: [], forecasts: [], observations }, box, job.source);
  return out;
}

/** Is a source's every part fresh (built in the last 55 minutes)? Then it waits for the next hour. */
export const coresFresh = (cores: Record<string, CoreEntry> | undefined, source: string) => {
  const mine = Object.values(cores ?? {}).filter((c) => c.source === source);
  return mine.length > 0 && mine.every((c) => Date.now() - Date.parse(c.generatedAt) <= 55 * 60e3);
};

/**
 * Keep each part's newest `keep` core files; drop the folders of parts the manifest no longer names (the countries'
 * files from before parts: core/no/, core/at/) and the files from before regions (core/<time>/).
 */
export async function pruneCores(store: ObjectStore, parts: Set<string>, keep = 48) {
  for (const dir of await store.children('core/')) {
    if (/^\d{8}T/.test(dir) || !parts.has(dir)) {
      await store.deletePrefix(`core/${dir}/`);
      continue;
    }
    const all = (await store.children(`core/${dir}/`)).sort().reverse();
    for (const old of all.slice(keep)) await store.deletePrefix(`core/${dir}/${old}/`);
  }
}
