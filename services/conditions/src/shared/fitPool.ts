// Fitting coarse tiles on worker threads. A fit (unpack about 16 finer tiles, fit, pack) takes 50–70 ms of CPU; on the
// main thread it made MET Nordic's fitting take 7 minutes on one core (measured 2026-12-11). The tiles travel packed
// (gzip): copying them unpacked costs more than the fit. With no workers it runs in the process.
import { Worker } from 'node:worker_threads';
import { fitFiles, type FitInput } from '../products/fitJob';
import { log } from './log';

export class FitPool {
  private workers: { worker: Worker; busy: number }[];
  private pending = new Map<number, { resolve: (r: Uint8Array | undefined) => void; reject: (e: Error) => void }>();
  private next = 0;

  constructor(size: number) {
    this.workers = Array.from({ length: size }, () => {
      const worker = new Worker(new URL('./fitWorker.ts', import.meta.url));
      const w = { worker, busy: 0 };
      worker.on('message', ({ id, out, error }) => {
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        w.busy--;
        error ? p.reject(error) : p.resolve(out);
      });
      worker.on('error', (err) => log.error('fitting thread failed', { err }));
      worker.unref();
      return w;
    });
  }

  fit(input: FitInput): Promise<Uint8Array | undefined> {
    if (!this.workers.length) return Promise.resolve(fitFiles(input));
    const w = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a));
    const id = this.next++;
    w.busy++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      w.worker.postMessage({ id, input });
    });
  }
}
