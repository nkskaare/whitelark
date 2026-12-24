// One worker thread of the fitting pool (fitPool.ts).
import { parentPort } from 'node:worker_threads';
import { fitFiles, type FitInput } from '../products/fitJob';

parentPort!.on('message', ({ id, input }: { id: number; input: FitInput }) => {
  try {
    // A copy of its own: zlib's Buffer may sit in Node's shared pool, which can't be transferred.
    const fitted = fitFiles(input),
      out = fitted && new Uint8Array(fitted);
    parentPort!.postMessage({ id, out }, out ? [out.buffer] : []);
  } catch (e) {
    parentPort!.postMessage({ id, error: e }); // with its stack: errors can be sent
  }
});
