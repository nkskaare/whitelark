// The builder: one job that makes everything ahead, so serving is reading files (the Worker, services/edge).
// Every few minutes it checks each model for a new run; for a new one (or, with BUILD_MIN_HOURS, one far enough after
// the last built: shared/spacing.ts) it makes the model's finest tiles (1 km for MET
// Nordic and ICON-CH, 9 km for the others) over the regions that use it, fits the coarser levels
// from them, makes wind aloft (models with pressure levels of their own: 9 km and 18 km, the next 48 hours), and then
// points the manifest at the new run and deletes runs
// older than the few it keeps. Each model builds on its own (a long MET Nordic run doesn't hold up ECMWF); requests to
// the source share one limit (SOURCE_REQUESTS). Each hour it also makes a new core file.
import {
  ALOFT_HOURS,
  ALOFT_LEVEL,
  ALOFT_TOP,
  MAX_LEVEL,
  PREBUILT_GROUPS,
  TILE_FORMAT,
  parentOf,
  runContents,
  runKey,
  sourceInfo,
  tileKey,
  tilesFor,
  type BBox,
  type ConditionsManifest,
  type RunContents,
  type TileId,
} from '@whitelark/core';
import {
  around,
  boxesForDaily,
  boxesForModel,
  buildPlan,
  builtCountries,
  config,
  countriesUsing,
} from './shared/config';
import { finestOf } from './shared/context';
import { BudgetExceeded } from './shared/budget';
import { buildCores, coreJobs, coresFresh, pruneCores } from './products/core';
import { buildDaily, dailyDue, dailyProducts, pruneDaily } from './products/daily';
import type { Context } from './shared/context';
import { stationsRound } from './products/stations';
import { runDue } from './shared/spacing';
import { log } from './shared/log';

const GROUPS = PREBUILT_GROUPS;

/** Failed tiles written one by one per pool; more are only counted (a source that is down fails thousands). */
const FAILURES_LOGGED = 5;

/** Run jobs with at most n at once; stop starting new ones after a budget error. */
async function pool<T extends TileId | { id: TileId }>(
  about: { model: string; run: string },
  items: T[],
  n: number,
  fn: (t: T) => Promise<void>,
) {
  let next = 0,
    failed = 0,
    stop: unknown;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length && !stop) {
        const item = items[next++];
        try {
          await fn(item);
        } catch (e) {
          if (e instanceof BudgetExceeded) stop = e;
          else if (++failed <= FAILURES_LOGGED)
            log.warn('tile failed', { ...about, tile: tileKey('id' in item ? item.id : item), err: e });
        }
      }
    }),
  );
  if (failed > FAILURES_LOGGED) log.warn('more tiles failed', { ...about, count: failed - FAILURES_LOGGED });
  if (stop) throw stop;
}

const unique = (ids: TileId[]) => [...new Map(ids.map((t) => [tileKey(t), t])).values()];

async function buildRun(ctx: Context, model: string, run: string, boxes: BBox[]): Promise<RunContents> {
  const t0 = Date.now(),
    before = { ...(ctx.tiles.byModel.get(model) ?? { fetched: 0, fitted: 0, empty: 0, read: 0, calls: 0 }) },
    finest = finestOf(model),
    about = { model, run: runKey(run) };
  // The run's tiles are written as whole sets (shared/tileStorage.ts), readable for everyone once all are made.
  const aloft = !!sourceInfo(model)?.ports.includes('aloft');
  ctx.tiles.beginRun(model, run, aloft ? [...GROUPS, 'aloft'] : GROUPS);
  let ok = false,
    tFinest = t0,
    tFitted = t0,
    tAloft = t0;
  try {
    // The finest level: every group of a tile in one fetch; tiles without land are left out.
    let level: TileId[] = unique(boxes.flatMap((b) => tilesFor(b, finest)));
    await pool(about, level, config.build.concurrency, (id) => ctx.tiles.makeFinest(model, run, GROUPS, id));
    tFinest = Date.now();
    // Every coarser level, fitted from the one below.
    for (let l = finest + 1; l <= MAX_LEVEL; l++) {
      level = unique(level.map(parentOf));
      const jobs = level.flatMap((id) => GROUPS.map((group) => ({ id, group })));
      await pool(about, jobs, config.build.concurrency, ({ id, group }) => ctx.tiles.makeFitted(model, run, group, id));
    }
    tFitted = Date.now();
    // What the run holds, for the manifest. A run with no values (every fetch failed) must not replace the last one.
    const top = await Promise.all(
      level.flatMap((id) => GROUPS.map((group) => ctx.tiles.read(model, run, group, id).then((t) => t?.grid))),
    );
    const contents = runContents(top.filter((g) => !!g));
    if (!contents) throw new Error('no values in the run');
    // Wind aloft: only the levels the 3D wind view shows, and the next two days.
    if (aloft) {
      let level = unique(boxes.flatMap((b) => tilesFor(b, ALOFT_LEVEL)));
      await pool(about, level, config.build.concurrency, (id) =>
        ctx.tiles.makeFinest(model, run, ['aloft'], id, ALOFT_HOURS),
      );
      for (let l = ALOFT_LEVEL + 1; l <= ALOFT_TOP; l++) {
        level = unique(level.map(parentOf));
        await pool(about, level, config.build.concurrency, (id) => ctx.tiles.makeFitted(model, run, 'aloft', id));
      }
    }
    tAloft = Date.now();
    ok = true;
    return contents;
  } finally {
    const w = await ctx.tiles.endRun(model, run, ok);
    if (ok) {
      const s = ctx.tiles.byModel.get(model) ?? before;
      log.info('run built', {
        ...about,
        count: w.tiles,
        bytes: w.bytes,
        ms: Date.now() - t0,
        fetched: s.fetched - before.fetched,
        fitted: s.fitted - before.fitted,
        empty: s.empty - before.empty,
        calls: s.calls - before.calls,
        msFetch: tFinest - t0,
        msFit: tFitted - tFinest,
        msAloft: aloft ? tAloft - tFitted : undefined,
        msWrite: Date.now() - tAloft,
      });
    }
  }
}

let busy = false;
/** Models being built now, each on its own. */
const building = new Set<string>();
/** Manifest changes one at a time, each on the latest copy, so builds finishing together don't undo each other. */
let manifestQueue: Promise<unknown> = Promise.resolve();
function updateManifest(ctx: Context, change: (m: ConditionsManifest) => void): Promise<void> {
  const next = manifestQueue.then(async () => {
    const m: ConditionsManifest = (await ctx.manifest()) ?? { generatedAt: new Date().toISOString(), models: {} };
    m.builder = config.version;
    change(m);
    m.generatedAt = new Date().toISOString();
    await ctx.saveManifest(m);
  });
  manifestQueue = next.catch(() => undefined);
  return next;
}

/** A new run of one model: built, then put in the manifest, then older runs deleted. */
export async function buildModel(
  ctx: Context,
  model: string,
  run: string,
  latest: { availableAt: string; everySec: number },
  ahead: BBox[],
) {
  building.add(model);
  try {
    const contents = await buildRun(ctx, model, run, ahead);
    let runs: string[] = [];
    await updateManifest(ctx, (manifest) => {
      const m = manifest.models[model];
      runs = [run, ...(m?.runs ?? []).filter((r) => r !== run)].slice(0, config.build.keepRuns);
      manifest.models[model] = {
        ...contents,
        run,
        runs,
        availableAt: latest.availableAt,
        everySec: latest.everySec,
        built: ahead[0],
        builtAll: ahead.length ? ahead : undefined,
        builtAt: new Date().toISOString(),
        finest: finestOf(model),
        format: TILE_FORMAT,
      };
    });
    await ctx.tileStorage.prune('tiles', model, runs);
  } catch (e) {
    log.error('run stopped, tried again next time', { model, run: runKey(run), err: e });
  } finally {
    building.delete(model);
  }
}

export async function buildOnce(ctx: Context) {
  if (busy) return;
  busy = true;
  try {
    const manifest: ConditionsManifest = (await ctx.manifest()) ?? {
      generatedAt: new Date().toISOString(),
      models: {},
    };

    // A core file per part (an avalanche service, an EAWS member, an observation source), every hour.
    for (const job of coreJobs(builtCountries)) {
      if (coresFresh(manifest.cores, job.source)) continue;
      const built = await buildCores(ctx.store, job).catch((err) =>
        log.warn('core failed', { source: job.source, err }),
      );
      if (!built) continue;
      await updateManifest(ctx, (m) => {
        // The countries' files from before parts (no source) go: the app would show their forecasts twice.
        const kept = Object.entries(m.cores ?? {}).filter(([, c]) => c.source && c.source !== job.source);
        m.cores = { ...Object.fromEntries(kept), ...built };
        // The oldest apps read only `core`: Norway's avalanche forecasts.
        if (m.cores.varsom) m.core = { path: m.cores.varsom.path, generatedAt: m.cores.varsom.generatedAt };
      });
      await pruneCores(ctx.store, new Set(Object.keys((await ctx.manifest())?.cores ?? {})));
    }

    const models = [...new Set(buildPlan.flatMap((p) => p.models))];
    for (const model of models) {
      if (building.has(model)) continue;
      const latest = await ctx.source
        .lastRun(model)
        .catch((err) => log.warn('could not ask for the latest run, asked again next time', { model, err }));
      if (!latest) continue;
      const ahead = boxesForModel(model);
      if (!runDue(manifest.models[model], latest.run, ahead, config.build.minHours[model])) continue;
      if (Date.now() < Date.parse(latest.availableAt) + config.build.lagMin * 60e3) continue; // let our copy catch up
      void buildModel(ctx, model, latest.run, latest, ahead); // on its own: not waited for
    }

    // Daily history, the snow model and UV: once a day each, over the built countries in its footprint (the whole
    // build areas for UV, which covers the world).
    for (const p of dailyProducts()) {
      const id = p.source.product.id,
        old = manifest.daily?.[id];
      const ahead = boxesForDaily(id);
      if (!ahead.length || (!dailyDue(p, old) && old?.format === TILE_FORMAT)) continue;
      try {
        const built = await buildDaily(ctx, p, ahead);
        const days = [built.day, ...(old?.days ?? []).filter((d) => d !== built.day)].slice(0, config.build.keepDays);
        await updateManifest(ctx, (m) => {
          m.daily = { ...m.daily, [id]: { ...built, days, built: ahead[0], builtAll: ahead, format: TILE_FORMAT } };
        });
        await pruneDaily(ctx, id, days);
      } catch (e) {
        log.error('daily product stopped, tried again next time', { product: id, err: e });
      }
    }
  } finally {
    busy = false;
  }
}

export function startBuilder(ctx: Context) {
  for (const p of buildPlan)
    log.info('building ahead', {
      region: `${p.area.id} (${[...p.countries.map((c) => c.id), ...(p.area.shape ? [`shape ${p.area.shape}`] : [])].join(' ')})`,
      model: p.models.join(' '),
    });
  log.info('builder started', { store: ctx.store.kind, reason: `every ${config.build.everyMin} min` });
  for (const [model, h] of Object.entries(config.build.minHours))
    log.info('built less often', { model, reason: `BUILD_MIN_HOURS: at least ${h} h between runs` });
  // Each station network over the built countries in its footprint (Frost over Norway, SMHI over Sweden, …).
  const stationBox = (id: string) => around(countriesUsing(id).map((c) => c.bbox));
  if (ctx.stationSources.length) log.info('stations on', { source: ctx.stationSources.map((s) => s.id).join(' ') });
  else log.info('stations off', { reason: 'no FROST_CLIENT_ID, NVE_API_KEY or VEGVESEN_USER' });
  const tick = () => {
    // Stations on their own: a slow model run must not hold them up.
    if (ctx.stationSources.length)
      stationsRound(ctx.store, ctx.stations, ctx.stationSources, stationBox).catch((err) =>
        log.error('stations round failed', { err }),
      );
    buildOnce(ctx).catch((err) => log.error('build round failed', { err }));
  };
  tick();
  setInterval(tick, config.build.everyMin * 60e3);
}
