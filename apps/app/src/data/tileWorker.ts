// Decodes weather tiles off the main thread: unzip when the server didn't (no Content-Encoding), then the 16-bit file
// into numbers (core's decodeTile). The map stays smooth while a screen of tiles comes in.
import { decodeTile } from '@snowy/core';

type Request = { id: number; bytes: ArrayBuffer };
const post = (m: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);

async function unzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

self.addEventListener('message', async (e: MessageEvent<Request>) => {
  const { id, bytes } = e.data;
  try {
    const { header, grid } = decodeTile(await unzip(new Uint8Array(bytes)), { compact: true });
    post({ id, header, grid });
  } catch (err) {
    post({ id, error: String(err) });
  }
});
