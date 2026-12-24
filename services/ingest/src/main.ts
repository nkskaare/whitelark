// Ingest: run every adapter for an area and write one AreaBundle JSON.
// Usage: pnpm ingest [areaId]
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AREAS,
  type AreaBundle,
  type BundleIndex,
  type BundlePart,
  type CorePart,
  type Compression,
  streamGzip,
  type AvalancheForecastSource,
  type DailyConditionsSource,
  type ObservationSource,
  type WeatherModelSource,
  type WeatherVariable,
} from '@whitelark/core';
import {
  OpenMeteoAdapter,
  avalancheSources,
  dailySources as makeDaily,
  observationSources,
  onNotice,
} from '@whitelark/adapters';
import { logUncaught, nodeLogger } from '@whitelark/log/node';

const log = nodeLogger({ service: 'ingest' });
logUncaught(log);
onNotice((message, about) => log.warn(message, about));

// Wiring: the sources come from the registry (packages/core/src/sources.ts); add a source there, not here.
const avalanche: AvalancheForecastSource = avalancheSources()[0];
const observations: ObservationSource[] = observationSources();
// OPEN_METEO_URL: a self-hosted Open-Meteo (infra/, http://localhost:8080/v1/forecast), as for the conditions
// service; unset, the public API, which allows a few runs an hour.
const openMeteoUrl = process.env.OPEN_METEO_URL || undefined;
const weatherSources: WeatherModelSource[] = [new OpenMeteoAdapter(openMeteoUrl)];
const dailySources: DailyConditionsSource[] = makeDaily({ openMeteoUrl });

const VARIABLES: WeatherVariable[] = [
  'temperature',
  'windSpeed',
  'windGust',
  'windDirection',
  'precipitation',
  'rain',
  'snowfall',
  'cloudCover',
  'freezingLevel',
  'cloudBase',
  'cloudTop',
];
const HOURS = 168; // 7 days
const HOURLY_FOR = 72; // then 3-hourly
const PAST_DAYS = 14;
const FORECAST_DAYS = 2;
const GRID = { dLat: 0.08, dLon: 0.15 }; // ≈ 9 × 8 km
/** Wind aloft (the 3D wind view): pressure levels from ~800 m to ~5.5 km. */
const ALOFT = [925, 850, 700, 600, 500];

/** How the parts are packed (core's Compression interface): the app reads them with the same (data/compression.ts). */
const compression: Compression = streamGzip;

const OUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../apps/app/public/data');

async function attempt<T>(source: string, errors: AreaBundle['errors'], fn: () => Promise<T>, fallback: T) {
  const t0 = Date.now();
  try {
    const r = await fn();
    log.info('source read', { source, ms: Date.now() - t0 });
    return r;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log.warn('source failed', { source, err: e, ms: Date.now() - t0 });
    errors.push({ source, message });
    return fallback;
  }
}

async function inSeries<T>(jobs: (() => Promise<T>)[]): Promise<T[]> {
  const out: T[] = [];
  for (const j of jobs) out.push(await j());
  return out;
}

async function main() {
  const areaId = process.argv[2] ?? AREAS[0].id;
  const area = AREAS.find((a) => a.id === areaId);
  if (!area) throw new Error(`Unknown area ${areaId}. Known: ${AREAS.map((a) => a.id).join(', ')}`);
  log.info('ingesting', { region: area.id });

  const errors: AreaBundle['errors'] = [];
  const today = new Date();
  const dayAfter = new Date(today.getTime() + 2 * 86400e3);
  const weekAgo = new Date(today.getTime() - 7 * 86400e3);

  const regions = await attempt(`${avalanche.id}:regions`, errors, () => avalanche.regions(area.bbox), []);
  const [forecasts, obs, weather, daily] = await Promise.all([
    attempt(
      `${avalanche.id}:forecasts`,
      errors,
      () =>
        avalanche.forecasts(
          regions.map((r) => r.id),
          today,
          dayAfter,
        ),
      [],
    ),
    Promise.all(observations.map((s) => attempt(s.id, errors, () => s.search(area.bbox, weekAgo), []))),
    // One request per source at a time: Open-Meteo counts every location as a call and rate-limits per minute.
    inSeries(
      weatherSources.flatMap((s) =>
        s.models().map(
          (m) => () =>
            attempt(
              `${s.id}:${m.id}`,
              errors,
              () =>
                s.grid(m.id, {
                  bbox: area.bbox,
                  ...GRID,
                  hours: HOURS,
                  hourlyFor: HOURLY_FOR,
                  variables: VARIABLES,
                  aloft: ALOFT,
                }),
              null,
            ),
        ),
      ),
    ),
    Promise.all(
      dailySources.map((s) =>
        attempt(
          `${s.id}`,
          errors,
          () => s.daily({ bbox: area.bbox, ...GRID, pastDays: PAST_DAYS, forecastDays: FORECAST_DAYS }),
          null,
        ),
      ),
    ),
  ]);

  const generatedAt = new Date().toISOString();
  const core: CorePart = {
    regions,
    forecasts,
    observations: obs.flat().sort((a, b) => b.time.localeCompare(a.time)),
  };
  const grids = weather.filter((w) => w !== null);
  const dailies = daily.filter((d) => d !== null);

  // One packed JSON file per part (gzip, `compression`), so a device can choose what to download and keep offline.
  // Grids of numbers pack ~5x.
  const dir = resolve(OUT_DIR, area.id);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const parts: BundlePart[] = [];
  const write = async (part: Omit<BundlePart, 'file' | 'bytes'>, data: unknown) => {
    const file = `${part.id.replace(':', '.')}.json.gz`;
    const json = JSON.stringify(data, (_k, v) => (typeof v === 'number' && Number.isNaN(v) ? null : v));
    const gz = await compression.compress(new TextEncoder().encode(json));
    await writeFile(resolve(dir, file), gz);
    parts.push({ ...part, file, bytes: gz.length });
  };
  const days = (n: number) => `${Math.round(n / 24)} days`;
  await write(
    { id: 'core', kind: 'core', label: 'Avalanche forecasts, regions, observations', detail: 'required' },
    core,
  );
  for (const g of grids) {
    const span = Date.parse(g.times[g.times.length - 1]) - Date.parse(g.times[0]);
    await write(
      {
        id: `weather:${g.model.id}`,
        kind: 'weather',
        label: `${g.model.name} forecast`,
        detail: `${days(span / 3600e3)}, hourly to ${HOURLY_FOR} h · ${g.model.resolutionKm} km`,
      },
      g,
    );
  }
  for (const d of dailies)
    await write(
      {
        id: `daily:${d.product.id}`,
        kind: 'daily',
        label: d.product.name,
        detail: `${PAST_DAYS} days back, ${FORECAST_DAYS} ahead · ${Object.keys(d.values).length} variables`,
      },
      d,
    );

  const index: BundleIndex = { version: 2, generatedAt, area, errors, parts };
  await writeFile(resolve(dir, 'index.json'), JSON.stringify(index, null, 2));
  for (const old of [`${area.id}.json`, `${area.id}.json.gz`]) await rm(resolve(OUT_DIR, old), { force: true });

  const total = parts.reduce((s, p) => s + p.bytes, 0);
  for (const p of parts) log.info('part written', { part: p.id, bytes: p.bytes });
  log.info('bundle written', {
    region: area.id,
    count: parts.length,
    bytes: total,
    reason: `${regions.length} regions, ${forecasts.length} forecasts, ${core.observations.length} observations`,
  });
}

main().catch((err) => {
  log.error('ingest failed', { err });
  process.exit(1);
});
