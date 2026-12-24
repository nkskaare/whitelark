// Terrain overlays as MapLibre tile protocols:
//   whitelark-slope://{z}/{x}/{y}           slope-angle classes
//   whitelark-danger://{z}/{x}/{y}?v=N      slopes matching today's avalanche problems
//   whitelark-aspect://{z}/{x}/{y}          the way slopes face, 8 sectors (slopes of 10° and more)
//   whitelark-field://{z}/{x}/{y}?v=N       a height field (e.g. freezing level) or a layer of air (cloud) against the terrain
//   whitelark-filter://{z}/{x}/{y}?v=N      the terrain filter's rules
//   whitelark-sun://{z}/{x}/{y}?v=N         sun or shade on the terrain at a time: facing the sun, cast shadows, clouds
// The pixels come from terrainTiles.ts, worked out in a worker (terrainWorker.ts) and handed over as ImageBitmaps,
// so the main thread neither computes nor encodes a tile (docs/PLAN-performance.md, step 4a). Where there is no
// worker with OffscreenCanvas, the same code runs here. This file is the only part to rewrite for another map engine.
import * as maplibregl from 'maplibre-gl';
import { eventError, log } from '../log/log';
import { getScales, scalesVersion } from '../scales';
import {
  currentDem,
  dangerContext,
  fieldContext,
  filterContext,
  renderTile,
  renderTileGl,
  setTileScales,
  sunContext,
  type TileKind,
} from './terrainTiles';
import type { FromWorker, ToWorker } from './terrainWorker';

export {
  dangerContext,
  demSourceId,
  elevationSampler,
  fieldContext,
  filterContext,
  HORIZON_STEPS,
  onlineDem,
  pointHorizon,
  setDemProvider,
  sunContext,
  terrainAt,
  type DemProvider,
} from './terrainTiles';

const KINDS: TileKind[] = ['slope', 'danger', 'aspect', 'field', 'filter', 'sun'];

let worker: Worker | undefined;
const waiting = new Map<number, { resolve: (b: ImageBitmap) => void; reject: (e: Error) => void }>();
let nextId = 0;
/** The worker's asks for elevation still running, to cancel when it gives up on them. */
const demAsked = new Map<number, AbortController>();

function startWorker() {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return undefined;
  try {
    const w = new Worker(new URL('./terrainWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = async (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === 'tile') {
        const p = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.bitmap) p?.resolve(m.bitmap);
        else p?.reject(m.aborted ? new DOMException('aborted', 'AbortError') : new Error(m.error));
      } else if (m.type === 'demAsk') {
        // Elevation for the worker: this thread holds the pack, and the one download of each online tile.
        const send = (msg: ToWorker, t: Transferable[] = []) => w.postMessage(msg, t);
        const ac = new AbortController();
        demAsked.set(m.rid, ac);
        try {
          const bytes = await currentDem().tile(m.z, m.x, m.y, ac.signal);
          send({ type: 'demBytes', rid: m.rid, bytes }, bytes ? [bytes] : []);
        } catch (err) {
          if (!ac.signal.aborted) send({ type: 'demBytes', rid: m.rid, error: String((err as Error)?.message ?? err) });
        } finally {
          demAsked.delete(m.rid);
        }
      } else if (m.type === 'demAbort') {
        demAsked.get(m.rid)?.abort();
      }
    };
    // It didn't load, or broke outside a tile: what waits for it would wait for ever. From here on this thread draws.
    w.onerror = (e) => {
      log.error('terrain worker failed, drawing without it', { err: eventError(e) });
      w.terminate();
      worker = undefined;
      for (const p of waiting.values()) p.reject(new Error('the terrain worker failed'));
      waiting.clear();
      for (const ask of demAsked.values()) ask.abort();
      demAsked.clear();
    };
    return w;
  } catch (err) {
    log.error('terrain worker did not start, drawing without it', { err });
    return undefined;
  }
}

/** What the worker was last told, so each change goes over once, before the first tile that needs it. */
const sent = { scales: -1, dem: '', filter: -1, danger: -1, field: -1, sun: -1 };

function syncWorker(w: Worker) {
  const send = (m: ToWorker) => w.postMessage(m);
  if (sent.scales !== scalesVersion()) {
    sent.scales = scalesVersion();
    send({ type: 'scales', scales: getScales() });
  }
  const dem = currentDem();
  if (sent.dem !== dem.id) {
    sent.dem = dem.id;
    send({ type: 'dem', id: dem.id, maxZoom: dem.maxZoom });
  }
  if (sent.filter !== filterContext.version) {
    sent.filter = filterContext.version;
    send({ type: 'filter', ctx: filterContext });
  }
  if (sent.danger !== dangerContext.version) {
    sent.danger = dangerContext.version;
    send({ type: 'danger', ctx: dangerContext });
  }
  if (sent.sun !== sunContext.version) {
    sent.sun = sunContext.version;
    send({ type: 'sun', ctx: sunContext });
  }
  if (sent.field !== fieldContext.version) {
    sent.field = fieldContext.version;
    const { phase, ...rest } = fieldContext;
    send({ type: 'field', ctx: { ...rest, phase: phase && { ...phase, estimator: phase.estimator.id } } });
  }
}

function inWorker(w: Worker, kind: TileKind, url: string, signal: AbortSignal): Promise<ImageBitmap> {
  syncWorker(w);
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.postMessage({ type: 'tile', id, kind, url } satisfies ToWorker);
    signal.addEventListener('abort', () => w.postMessage({ type: 'abort', id } satisfies ToWorker), { once: true });
  });
}

/** On this thread, where there is no worker: the same drawing on the graphics card. */
function here(kind: TileKind, url: string, signal: AbortSignal): Promise<ImageBitmap> {
  setTileScales(getScales());
  return renderTileGl(kind, url, signal);
}

/** The CPU reference (renderTile), on this thread: only for compareTile. */
async function reference(kind: TileKind, url: string, signal: AbortSignal): Promise<ImageBitmap> {
  setTileScales(getScales());
  return createImageBitmap(new ImageData(await renderTile(kind, url, signal), 256, 256));
}

export function registerAnalysisProtocols() {
  worker ??= startWorker();
  if (import.meta.env.DEV)
    (window as unknown as { whitelarkTiles: unknown }).whitelarkTiles = {
      compareTile,
      worker: () => !!worker,
      contexts: { field: fieldContext, sun: sunContext, filter: filterContext, danger: dangerContext },
    }; // for the console
  for (const kind of KINDS)
    maplibregl.addProtocol(`whitelark-${kind}`, async (params, abort) => ({
      data: await (worker ? inWorker(worker, kind, params.url, abort.signal) : here(kind, params.url, abort.signal)),
    }));
}

/**
 * For checking (console, tests in the browser): one tile drawn by the graphics card (in the worker) and by the CPU
 * reference (renderTile, on this thread), and how far apart they are: the largest difference of any channel of any
 * pixel (0 = the same picture), and how many pixels differ by more than 2 of 255 (rounding).
 */
export async function compareTile(kind: TileKind, url: string) {
  if (!worker) return { worker: false, maxDiff: NaN };
  const signal = new AbortController().signal;
  const read = (b: ImageBitmap) => {
    const c = new OffscreenCanvas(256, 256).getContext('2d')!;
    c.drawImage(b, 0, 0);
    return c.getImageData(0, 0, 256, 256).data;
  };
  const [a, b] = await Promise.all([inWorker(worker, kind, url, signal), reference(kind, url, signal)]);
  const pa = read(a),
    pb = read(b);
  let maxDiff = 0,
    painted = 0,
    differ = 0;
  for (let k = 0; k < pa.length; k += 4) {
    let d = 0;
    for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(pa[k + c] - pb[k + c]));
    maxDiff = Math.max(maxDiff, d);
    if (d > 2) differ++;
    if (pa[k + 3]) painted++;
  }
  return { worker: true, maxDiff, differ, painted };
}
