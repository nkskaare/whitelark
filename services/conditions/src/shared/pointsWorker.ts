// One worker thread of the points pool (pointsPool.ts): its own Open-Meteo adapter, so reading the answers and
// working out freezing level and cloud from the pressure levels happen here, not on the main thread.
import { parentPort, workerData } from 'node:worker_threads';
import { OpenMeteoAdapter, RateLimited } from '@whitelark/adapters';

const adapter = new OpenMeteoAdapter(workerData.url);
parentPort!.on('message', async ({ id, args }: { id: number; args: Parameters<OpenMeteoAdapter['points']> }) => {
  try {
    parentPort!.postMessage({ id, result: await adapter.points(...args) });
  } catch (e) {
    const err = e as Error & { retryAfterSec?: number; status?: number };
    parentPort!.postMessage({
      id,
      error: {
        message: err.message,
        rateLimited: e instanceof RateLimited,
        retryAfterSec: err.retryAfterSec,
        status: err.status,
      },
    });
  }
});
