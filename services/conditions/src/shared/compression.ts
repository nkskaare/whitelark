// The service's compression (core's Compression interface, packages/core/src/compression.ts): every file it stores or
// sends is packed with `compression`, so another algorithm is one change here (and its reader in the app).
import { promisify } from 'node:util';
import { gunzip, gunzipSync, gzip, gzipSync } from 'node:zlib';
import { streamGzip, type SyncCompression } from '@whitelark/core';

const gzipAsync = promisify(gzip),
  gunzipAsync = promisify(gunzip);

/**
 * gzip with Node's zlib. The async calls run on Node's worker pool, off the main thread. Default level: 0.4 % larger
 * than level 9 on tiles, 35 % faster.
 */
export const nodeGzip: SyncCompression = {
  encoding: 'gzip',
  detect: streamGzip.detect,
  compress: async (b) => new Uint8Array(await gzipAsync(b)),
  decompress: async (b) => new Uint8Array(await gunzipAsync(b)),
  compressSync: (b) => new Uint8Array(gzipSync(b)),
  decompressSync: (b) => new Uint8Array(gunzipSync(b)),
};

export const compression: SyncCompression = nodeGzip;

/** Packed bytes as the Buffer the store and HTTP take (no copy). */
export const asBuffer = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength);
