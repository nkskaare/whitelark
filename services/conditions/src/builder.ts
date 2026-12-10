// The builder: one job (never one per API copy) that makes everything ahead, so serving is mostly static files.
// Every few minutes it checks each model for a new run; for a new one it makes the finest tiles over the build box and
// the kept places, fits the coarser levels from them, and then points the manifest at the new run and deletes runs
// older than the few it keeps. Each hour it also makes a new core file.
import { MAX_LEVEL, PREBUILT_GROUPS, parentOf, runKey, tileKey, tilesFor, type BBox, type ConditionsManifest, type TileGroup, type TileId } from '@snowy/core';
import { around, boxesUsing, buildPlan, config } from './shared/config';
import { BudgetExceeded } from './shared/budget';
import { buildCore, pruneCore } from './products/core';
import { buildDaily, dailyDue, dailyProducts, pruneDaily } from './products/daily';
import type { Context } from './shared/context';
import { stationsRound } from './products/stations';

const GROUPS = PREBUILT_GROUPS; // the aloft group is made when asked for

/** Run jobs with at most n at once; stop starting new ones after a budget error. */
async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let next = 0, stop: unknown;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length && !stop) {
      const item = items[next++];
      try {
        await fn(item);
      } catch (e) {
        if (e instanceof BudgetExceeded) stop = e;
        else console.warn(`  ✗ ${(e as Error).message}`);
      }
    }
  }));
  if (stop) throw stop;
}

const unique = (ids: TileId[]) => [...new Map(ids.map((t) => [tileKey(t), t])).values()];

async function buildRun(ctx: Context, model: string, run: string, boxes: BBox[]) {
  const t0 = Date.now(), before = { ...ctx.tiles.stats };
  let level: TileId[] = unique(boxes.flatMap((b) => tilesFor(b, 0)));
  for (let l = 0; l <= MAX_LEVEL; l++) {
    const jobs = level.flatMap((id) => GROUPS.map((group) => ({ id, group })));
    await pool(jobs, config.build.concurrency, async ({ id, group }) => {
      await ctx.tiles.make(model, run, group, id, 'refresh');
    });
    level = unique(level.map(parentOf));
  }
  const s = ctx.tiles.stats;
  console.log(`  ✓ ${model} ${runKey(run)}: ${s.fetched - before.fetched} fetched, ${s.fitted - before.fitted} fitted, ` +
    `${s.empty - before.empty} empty, ${s.calls - before.calls} calls, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

async function pruneRuns(ctx: Context, model: string, keep: string[]) {
  const keys = new Set(keep.map(runKey));
  for (const k of await ctx.store.children(`tiles/${model}/`)) {
    if (!keys.has(k)) console.log(`  − ${model} ${k}: ${await ctx.store.deletePrefix(`tiles/${model}/${k}/`)} files deleted`);
  }
}

let busy = false;

export async function buildOnce(ctx: Context) {
  if (busy) return;
  busy = true;
  try {
    await ctx.loadMask(true);
    const manifest: ConditionsManifest = (await ctx.manifest()) ?? { generatedAt: new Date().toISOString(), models: {} };
    if (config.publicBase) manifest.base = config.publicBase;
    const save = async () => {
      manifest.generatedAt = new Date().toISOString();
      await ctx.saveManifest(manifest);
    };

    // A core file per region (its avalanche forecasts and observations), every hour.
    for (const { region } of buildPlan) {
      const old = manifest.cores?.[region.id];
      if (old && Date.now() - Date.parse(old.generatedAt) <= 55 * 60e3) continue;
      const core = await buildCore(ctx.store, region).catch((e) => console.warn(`  ✗ core ${region.id}: ${e.message}`));
      if (!core) continue;
      manifest.cores = { ...manifest.cores, [region.id]: { path: core.path, generatedAt: core.generatedAt } };
      if (region.id === buildPlan[0].region.id) manifest.core = manifest.cores[region.id];
      await save();
      await pruneCore(ctx.store, region.id);
    }

    const places = await ctx.places();
    const models = [...new Set([...buildPlan.flatMap((p) => p.models), ...places.flatMap((p) => p.models)])];
    for (const model of models) {
      const latest = await ctx.source.lastRun(model).catch((e) => console.warn(`  ✗ run of ${model}: ${e.message}`));
      if (!latest) continue;
      const m = manifest.models[model];
      if (m?.run === latest.run) continue;
      if (Date.now() < Date.parse(latest.availableAt) + config.build.lagMin * 60e3) continue; // let our copy catch up
      const ahead = buildPlan.filter((p) => p.models.includes(model)).map((p) => p.bbox);
      const boxes = [...ahead, ...places.filter((p) => p.models.includes(model)).map((p) => p.bbox)];
      try {
        await buildRun(ctx, model, latest.run, boxes);
      } catch (e) {
        console.warn(`  … ${model} ${runKey(latest.run)} stopped: ${(e as Error).message}; tried again next time`);
        continue;
      }
      const runs = [latest.run, ...(m?.runs ?? []).filter((r) => r !== latest.run)].slice(0, config.build.keepRuns);
      manifest.models[model] = {
        run: latest.run, runs, availableAt: latest.availableAt, everySec: latest.everySec,
        built: ahead[0], builtAll: ahead.length ? ahead : undefined, builtAt: new Date().toISOString(),
      };
      await save();
      await pruneRuns(ctx, model, runs);
    }

    // Daily history and the snow model: once a day each, over the regions that use it and the kept places.
    for (const p of dailyProducts()) {
      const id = p.source.product.id, old = manifest.daily?.[id];
      const ahead = [...boxesUsing('dailyWeather', id), ...boxesUsing('snowpack', id)];
      if (!ahead.length || !dailyDue(p, old)) continue;
      try {
        const built = await buildDaily(ctx, p, [...ahead, ...places.map((x) => x.bbox)]);
        const days = [built.day, ...(old?.days ?? []).filter((d) => d !== built.day)].slice(0, config.build.keepDays);
        manifest.daily = { ...manifest.daily, [id]: { ...built, days, built: ahead[0], builtAll: ahead } };
        await save();
        await pruneDaily(ctx, id, days);
      } catch (e) {
        console.warn(`  … ${id} stopped: ${(e as Error).message}; tried again next time`);
      }
    }
  } finally {
    busy = false;
  }
}

export function startBuilder(ctx: Context) {
  for (const p of buildPlan) console.log(`Builder: ${p.region.name}: ${p.models.join(', ')} over ${JSON.stringify(p.bbox)}`);
  console.log(`  every ${config.build.everyMin} min, store ${ctx.store.kind}`);
  // Stations over the regions that have station networks.
  const stationBox = around(buildPlan.filter((p) => p.region.prefer.stations?.length).map((p) => p.bbox));
  console.log(ctx.stationSources.length ? `  Stations: ${ctx.stationSources.map((s) => s.id).join(', ')}` : '  Stations: off (no FROST_CLIENT_ID, NVE_API_KEY or VEGVESEN_USER)');
  const tick = () => {
    // Stations on their own: a slow model run must not hold them up.
    if (ctx.stationSources.length && stationBox) stationsRound(ctx.store, ctx.stations, ctx.stationSources, stationBox).catch((e) => console.error('stations:', e));
    buildOnce(ctx).catch((e) => console.error('builder:', e));
  };
  tick();
  setInterval(tick, config.build.everyMin * 60e3);
}
