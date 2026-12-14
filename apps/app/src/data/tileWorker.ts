// Decodes weather tiles off the main thread: unpack when the browser didn't (no Content-Encoding), then the JSON
// into Float32Arrays (core's decodeTile). The map stays smooth while a screen of tiles comes in.
import { decodeTile, unpack } from '@whitelark/core';
import { compression } from './compression';

type Request = { id: number; bytes: ArrayBuffer };
const post = (m: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);

self.addEventListener('message', async (e: MessageEvent<Request>) => {
  const { id, bytes } = e.data;
  try {
    const { header, grid } = decodeTile(await unpack(compression, new Uint8Array(bytes)), { compact: true });
    post({ id, header, grid });
  } catch (err) {
    post({ id, error: String(err) });
  }
});
