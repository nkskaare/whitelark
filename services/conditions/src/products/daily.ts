// Daily history and the snow model as tiles, built once a day: MET Nordic's daily values (new snow, rain, strongest
// wind and its direction, temperature) from our Open-Meteo, and NVE's seNorge snow model (snow depth, new snow, wet
// snow). Same lattice, levels and file as the weather tiles; each product's tiles hold all its variables for 14 days
// back and 2 ahead, at daily/<product>/<day>/<level>/<x>/<y>.json, written once and never changed.
import { asBuffer, compression } from '../shared/compression';
import {
  BASE_LEVEL, MAX_LEVEL, aggregateTile, dailyPath, dayKey, encodeTile, parentOf, tileGeometry, tileKey, tilePoints, tilesFor,
  type BBox, type DailyVariable, type ManifestDaily, type TileGrid, type TileId, type TileableDailySource,
} from '@whitelark/core';
import { OpenMeteoDailyAdapter, SeNorgeAdapter, dailySources } from '@whitelark/adapters';
import { config, publicApi } from '../shared/config';
import { getJsonObject, putJsonObject } from '../shared/store';
import { IMMUTABLE } from './tiles';
import type { Context } from '../shared/context';

type Product = {
  source: TileableDailySource;
  /** Built once a day from this hour (Oslo time) on: when the source has the day's data. */
  fromHour: number;
  /** Requests at once: our own Open-Meteo takes more than NVE's public API should get. */
  concurrency: number;
  /** Only points inside Norway's outline (seNorge has no cells in the sea or Sweden), not every cell touching land. */
  centreOnLand: boolean;
};

/** How each daily product is built (the sources come from the registry). seNorge's day appears about 11:15 Oslo time. */
const BUILD: Record<string, Omit<Product, 'source'>> = {
  'met-nordic-daily': { fromHour: 6, concurrency: config.build.concurrency, centreOnLand: false },
  senorge: { fromHour: 12, concurrency: 2, centreOnLand: true },
};

export function dailyProducts(): Product[] {
  const all: Product[] = dailySources({ openMeteoUrl: config.openMeteoUrl }).map((source) => ({
    source, ...(BUILD[source.product.id] ?? { fromHour: 12, concurrency: 2, centreOnLand: true }),
  }));
  return all.filter((p) => config.build.daily.includes(p.source.product.id) && !(publicApi && p.source instanceof OpenMeteoDailyAdapter));
}

const osloDay = (d = new Date()) => d.toLocaleDateString('sv', { timeZone: 'Europe/Oslo' });
const osloHour = (d = new Date()) => Number(d.toLocaleString('en-GB', { timeZone: 'Europe/Oslo', hour: '2-digit', hour12: false }));

/** Is a build of this product due: a new day past its hour, or today's again an hour after one with failed tiles? */
export const dailyDue = (p: Product, m?: ManifestDaily) =>
  osloHour() >= p.fromHour && (m?.day !== osloDay() || (!!m.failed && Date.now() - Date.parse(m.builtAt) > 3600e3));

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

/** Build all levels of one product over the boxes. Returns what the manifest needs. */
export async function buildDaily(ctx: Context, p: Product, boxes: BBox[]): Promise<ManifestDaily> {
  const t0 = Date.now(), day = osloDay(), product = p.source.product, mask = ctx.maskFor(product.id);
  const made = new Map<string, TileGrid>();
  let fetched = 0, failed = 0, points = 0, days: string[] = [], forecastFrom: string | undefined;
  const save = async (id: TileId, g: TileGrid) => {
    made.set(tileKey(id), g);
    await ctx.store.put(dailyPath(product.id, day, id), asBuffer(await compression.compress(encodeTile(id, g))),
      { contentType: 'application/json', encoding: compression.encoding, cacheControl: IMMUTABLE });
  };

  const noCellKey = `state/${product.id}-no-cell.json`;
  if (p.source instanceof SeNorgeAdapter) p.source.pointsWithoutCell = (await getJsonObject<string[]>(ctx.store, noCellKey)) ?? [];
  const level0 = [...new Map(boxes.flatMap((b) => tilesFor(b, BASE_LEVEL)).map((t) => [tileKey(t), t])).values()];
  await pool(level0, p.concurrency, async (id) => {
    const all = tilePoints(id);
    const want = all.map((q, k) => ({ ...q, k })).filter((q) =>
      mask.covers(q.lat, q.lon, BASE_LEVEL) && (!p.centreOnLand || mask.inside(q.lat, q.lon)));
    if (!want.length) return;
    try {
      const s = await p.source.dailyPoints({ points: want, pastDays: config.build.pastDays, forecastDays: config.build.forecastDays });
      days = s.days;
      forecastFrom = s.forecastFrom;
      const values: TileGrid['values'] = {};
      for (const [v, perDay] of Object.entries(s.values) as [DailyVariable, number[][]][]) {
        values[v] = perDay.map((row) => {
          const full = new Array<number>(all.length).fill(NaN);
          want.forEach((q, i) => (full[q.k] = row[i]));
          return full;
        });
      }
      const { bbox, nx, ny } = tileGeometry(id);
      await save(id, {
        model: { id: product.id, name: product.name, provider: product.provider, resolutionKm: product.resolutionKm },
        source: p.source.id, fetchedAt: new Date().toISOString(), bbox, nx, ny, times: s.days, values,
      });
      fetched++;
      points += want.length;
    } catch (e) {
      failed++;
      console.warn(`  ✗ ${product.id} ${tileKey(id)}: ${(e as Error).message}`);
    }
  });
  if (p.source instanceof SeNorgeAdapter) await putJsonObject(ctx.store, noCellKey, p.source.pointsWithoutCell);
  if (!fetched) throw new Error('no tiles fetched');

  let level = level0;
  for (let l = BASE_LEVEL + 1; l <= MAX_LEVEL; l++) {
    level = [...new Map(level.map(parentOf).map((t) => [tileKey(t), t])).values()];
    for (const id of level) {
      try {
        await save(id, aggregateTile(id, (t) => made.get(tileKey(t))));
      } catch { /* no finer tiles under it */ }
    }
  }
  console.log(`  ✓ ${product.id} ${dayKey(day)}: ${fetched} tiles fetched (${points} points), ${failed} failed, ${made.size - fetched} fitted, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return { day, days: [day], forecastFrom, name: product.name, builtAt: new Date().toISOString(), failed: failed || undefined };
}

/** Delete builds of a product older than the days kept. */
export async function pruneDaily(ctx: Context, product: string, keep: string[]) {
  const keys = new Set(keep.map(dayKey));
  for (const k of await ctx.store.children(`daily/${product}/`)) {
    if (!keys.has(k)) console.log(`  − ${product} ${k}: ${await ctx.store.deletePrefix(`daily/${product}/${k}/`)} files deleted`);
  }
}
