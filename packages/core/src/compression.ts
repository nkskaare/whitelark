// How stored and sent files are compressed: one interface, so gzip can be swapped for another algorithm later (Brotli,
// zstd) in one place per side. Core holds the interface and a gzip on the Compression Streams standard (browsers and
// Node); the conditions service adds a Node gzip that also works synchronously (services/conditions/src/shared).

export interface Compression {
  /** The HTTP Content-Encoding name, also stored with the file: 'gzip'. */
  readonly encoding: string;
  /** Whether bytes start the way this algorithm's output does (its magic bytes). */
  detect(bytes: Uint8Array): boolean;
  compress(bytes: Uint8Array): Promise<Uint8Array>;
  decompress(bytes: Uint8Array): Promise<Uint8Array>;
}

/** The same, with blocking versions for code that can't wait (the service's tile fitting on worker threads). */
export interface SyncCompression extends Compression {
  compressSync(bytes: Uint8Array): Uint8Array;
  decompressSync(bytes: Uint8Array): Uint8Array;
}

async function pipe(bytes: Uint8Array, through: CompressionStream | DecompressionStream) {
  const out = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(through);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** gzip with the Compression Streams API (default level). */
export const streamGzip: Compression = {
  encoding: 'gzip',
  detect: (b) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b,
  compress: (b) => pipe(b, new CompressionStream('gzip')),
  decompress: (b) => pipe(b, new DecompressionStream('gzip')),
};

/**
 * Bytes as they were before compression. A server may send a file with Content-Encoding, and then the browser has
 * already unpacked it; so look at the bytes rather than trust headers: unpacked bytes come back as they are.
 */
export const unpack = (c: Compression, bytes: Uint8Array): Promise<Uint8Array> =>
  c.detect(bytes) ? c.decompress(bytes) : Promise.resolve(bytes);

export const unpackSync = (c: SyncCompression, bytes: Uint8Array): Uint8Array =>
  c.detect(bytes) ? c.decompressSync(bytes) : bytes;
