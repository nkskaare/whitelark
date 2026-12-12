// The terrain overlays' tiles, off the main thread (docs/PLAN-performance.md, step 4a). The same code as on the main
// thread (terrainTiles.ts), with its own caches; the main thread (analysisProtocol.ts) sends the contexts when they
// change and asks for tiles, and gets each back as an ImageBitmap that MapLibre draws as it is (no PNG either way).
// Elevation from the network is fetched here; from an offline pack it is asked of the main thread, which holds the pack.
import { phaseEstimator, type Scale, type ScaleId } from '@snowy/core';
import {
  dangerContext, fieldContext, filterContext, onlineDem, renderTile, setDemProvider, setTileScales, sunContext, type TileKind,
} from './terrainTiles';

export type ToWorker =
  | { type: 'tile'; id: number; kind: TileKind; url: string }
  | { type: 'abort'; id: number }
  | { type: 'dem'; id: string; maxZoom: number; online: boolean }
  | { type: 'demBytes'; rid: number; bytes?: ArrayBuffer; error?: string }
  | { type: 'scales'; scales: Record<ScaleId, Scale> }
  | { type: 'filter'; ctx: typeof filterContext }
  | { type: 'danger'; ctx: typeof dangerContext }
  | { type: 'sun'; ctx: typeof sunContext }
  /** The phase estimator goes by its id (functions don't cross to a worker). */
  | { type: 'field'; ctx: Omit<typeof fieldContext, 'phase'> & { phase?: Omit<NonNullable<typeof fieldContext.phase>, 'estimator'> & { estimator: string } } };

export type FromWorker =
  | { type: 'tile'; id: number; bitmap?: ImageBitmap; error?: string; aborted?: boolean }
  | { type: 'demAsk'; rid: number; z: number; x: number; y: number };

const post = (m: FromWorker, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, transfer);

const running = new Map<number, AbortController>();
const demAsks = new Map<number, { resolve: (b: ArrayBuffer | undefined) => void; reject: (e: Error) => void }>();
let nextAsk = 0;

self.addEventListener('message', async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  switch (m.type) {
    case 'scales': return setTileScales(m.scales);
    case 'filter': return void Object.assign(filterContext, m.ctx);
    case 'danger': return void Object.assign(dangerContext, m.ctx);
    case 'sun': return void Object.assign(sunContext, m.ctx);
    case 'field': {
      const { phase, ...rest } = m.ctx;
      Object.assign(fieldContext, rest, { phase: phase && { ...phase, estimator: phaseEstimator(phase.estimator) } });
      if (!('upper' in rest)) fieldContext.upper = undefined;
      return;
    }
    case 'dem':
      return setDemProvider(m.online ? onlineDem : {
        id: m.id,
        maxZoom: m.maxZoom,
        tile: (z, x, y) => new Promise((resolve, reject) => {
          const rid = nextAsk++;
          demAsks.set(rid, { resolve, reject });
          post({ type: 'demAsk', rid, z, x, y });
        }),
      });
    case 'demBytes': {
      const ask = demAsks.get(m.rid);
      demAsks.delete(m.rid);
      if (m.error) ask?.reject(new Error(m.error));
      else ask?.resolve(m.bytes);
      return;
    }
    case 'abort': return running.get(m.id)?.abort();
    case 'tile': {
      const ac = new AbortController();
      running.set(m.id, ac);
      try {
        const px = await renderTile(m.kind, m.url, ac.signal);
        const bitmap = await createImageBitmap(new ImageData(px, 256, 256));
        post({ type: 'tile', id: m.id, bitmap }, [bitmap]);
      } catch (err) {
        post({ type: 'tile', id: m.id, aborted: ac.signal.aborted, error: String((err as Error)?.message ?? err) });
      } finally {
        running.delete(m.id);
      }
    }
  }
});
