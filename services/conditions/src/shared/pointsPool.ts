// Open-Meteo's points on several threads. One answer for 100 points at 1 km is a few MB of JSON with the pressure
// levels, and working out freezing level and cloud from them takes about 0.1 s of CPU: on one thread that caps a build
// at about 10 answers a second, while our own Open-Meteo gives 60 (measured 2026-12-10). The pool sends each call to the
// least busy worker; everything else (models, cost, runs) stays on the main thread.
import { Worker } from 'node:worker_threads';
import type { PointSeries, PointsRequest, TileableWeatherSource } from '@whitelark/core';
import { OpenMeteoAdapter, RateLimited } from '@whitelark/adapters';
import { log } from './log';

type Pending = { resolve: (r: PointSeries) => void; reject: (e: Error) => void };

export class PointsPool implements TileableWeatherSource {
  readonly id: string;
  private workers: { worker: Worker; busy: number }[];
  private pending = new Map<number, Pending>();
  private next = 0;

  constructor(
    private local: OpenMeteoAdapter,
    url: string,
    size: number,
  ) {
    this.id = local.id;
    this.workers = Array.from({ length: size }, () => {
      const worker = new Worker(new URL('./pointsWorker.ts', import.meta.url), { workerData: { url } });
      const w = { worker, busy: 0 };
      worker.on('message', ({ id, result, error, notice }) => {
        if (notice) return log.warn(notice.message, notice.about);
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        w.busy--;
        if (!error) return p.resolve(result);
        // Rate limits keep their type: the tile store stops the build on them.
        p.reject(
          error.rateLimited
            ? new RateLimited(error.message, '', error.retryAfterSec ?? 60)
            : Object.assign(new Error(error.message, { cause: error.cause }), {
                status: error.status,
                stack: error.stack,
              }),
        );
      });
      worker.on('error', (err) => log.error('points thread failed', { err }));
      worker.unref();
      return w;
    });
  }

  models() {
    return this.local.models();
  }
  cost(...args: Parameters<OpenMeteoAdapter['cost']>) {
    return this.local.cost(...args);
  }
  lastRun(modelId: string) {
    return this.local.lastRun(modelId);
  }
  grid(...args: Parameters<OpenMeteoAdapter['grid']>) {
    return this.local.grid(...args);
  }

  points(modelId: string, points: { lat: number; lon: number }[], req: PointsRequest): Promise<PointSeries> {
    const w = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a));
    const id = this.next++;
    w.busy++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.worker.postMessage({ id, args: [modelId, points, req] });
    });
  }
}
