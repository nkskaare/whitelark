// The terrain overlays' tiles, off the main thread (docs/PLAN-performance.md, steps 4a and 4b), drawn by the graphics
// card (terrainTiles.ts → terrainGl.ts), with its own caches; the main thread (analysisProtocol.ts) sends the contexts when they
// change and asks for tiles, and gets each back as an ImageBitmap that MapLibre draws as it is (no PNG either way).
// Elevation is asked of the main thread, which holds the offline pack and the one download of each online tile (shared
// with the map's 3D terrain and relief shading).
import { phaseEstimator, type Scale, type ScaleId } from '@whitelark/core';
import type { HeightTile } from './terrainFetch';
import {
  dangerContext,
  fieldContext,
  filterContext,
  renderTileGl,
  setDemProvider,
  setTileScales,
  sunContext,
  type TileKind,
} from './terrainTiles';

export type ToWorker =
  | { type: 'tile'; id: number; kind: TileKind; url: string }
  | { type: 'abort'; id: number }
  | { type: 'dem'; id: string; maxZoom: number }
  | { type: 'demBytes'; rid: number; bytes?: HeightTile; error?: string }
  | { type: 'scales'; scales: Record<ScaleId, Scale> }
  | { type: 'filter'; ctx: typeof filterContext }
  | { type: 'danger'; ctx: typeof dangerContext }
  | { type: 'sun'; ctx: typeof sunContext }
  /** The phase estimator goes by its id (functions don't cross to a worker). */
  | {
      type: 'field';
      ctx: Omit<typeof fieldContext, 'phase'> & {
        phase?: Omit<NonNullable<typeof fieldContext.phase>, 'estimator'> & { estimator: string };
      };
    };

export type FromWorker =
  | { type: 'tile'; id: number; bitmap?: ImageBitmap; error?: string; aborted?: boolean }
  | { type: 'demAsk'; rid: number; z: number; x: number; y: number }
  | { type: 'demAbort'; rid: number };

const post = (m: FromWorker, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, transfer);

const running = new Map<number, AbortController>();
const demAsks = new Map<number, { resolve: (b: HeightTile | undefined) => void; reject: (e: Error) => void }>();
let nextAsk = 0;

self.addEventListener('message', async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  switch (m.type) {
    case 'scales':
      return setTileScales(m.scales);
    case 'filter':
      return void Object.assign(filterContext, m.ctx);
    case 'danger':
      return void Object.assign(dangerContext, m.ctx);
    case 'sun':
      return void Object.assign(sunContext, m.ctx);
    case 'field': {
      const { phase, ...rest } = m.ctx;
      Object.assign(fieldContext, rest, { phase: phase && { ...phase, estimator: phaseEstimator(phase.estimator) } });
      if (!('upper' in rest)) fieldContext.upper = undefined;
      return;
    }
    case 'dem':
      return setDemProvider({
        id: m.id,
        maxZoom: m.maxZoom,
        tile: (z, x, y, signal) =>
          new Promise((resolve, reject) => {
            if (signal.aborted) return reject(new DOMException('aborted', 'AbortError'));
            const rid = nextAsk++;
            demAsks.set(rid, { resolve, reject });
            post({ type: 'demAsk', rid, z, x, y });
            signal.addEventListener(
              'abort',
              () => {
                if (!demAsks.delete(rid)) return;
                post({ type: 'demAbort', rid });
                reject(new DOMException('aborted', 'AbortError'));
              },
              { once: true },
            );
          }),
      });
    case 'demBytes': {
      const ask = demAsks.get(m.rid);
      demAsks.delete(m.rid);
      if (m.error) ask?.reject(new Error(m.error));
      else ask?.resolve(m.bytes);
      return;
    }
    case 'abort':
      return running.get(m.id)?.abort();
    case 'tile': {
      const ac = new AbortController();
      running.set(m.id, ac);
      try {
        const bitmap = await renderTileGl(m.kind, m.url, ac.signal);
        post({ type: 'tile', id: m.id, bitmap }, [bitmap]);
      } catch (err) {
        post({ type: 'tile', id: m.id, aborted: ac.signal.aborted, error: String((err as Error)?.message ?? err) });
      } finally {
        running.delete(m.id);
      }
    }
  }
});
