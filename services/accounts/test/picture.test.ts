// Uploaded pictures: small JPEGs only, and nothing in them but the picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PICTURE, PICTURE_START } from '@whitelark/core/src/profile';
import { cleanJpeg } from '../src/picture';
import { server } from './server';

/** 16 by 16 test colours. */
const JPEG = new Uint8Array(
  Buffer.from(
    '/9j/4AAQSkZJRgABAgAAAQABAAD/2wBDAAgoKC8oLzc3Nzc3N0E8QUNDQ0FBQUFDQ0NISEhVVVVISEhDQ0hIUFBVVVxfXFdXVVdfX2RkZHh4c3OMjJGsrM//xABtAAEBAAAAAAAAAAAAAAAAAAAFBgEBAQEAAAAAAAAAAAAAAAAABgMAEAEAAQMEAwEBAAAAAAAAAAABAgMRACFhMVFBBCKBEhEAAgEDAgUFAQEAAAAAAAAAAQIDERIAIQRhQXETMdJRMoEjcpH/wAARCAAQABADARIAAhIAAxIA/9oADAMBAAIRAxEAPwCZ/mVChBFGQSuLw2Trw65QyIVaMPuJaMY+HgDvbFMEMbmrKG/oVH+HTlhyDcur2iJm+z6cysXEoNPyCBOF5qx6nx0yEgO37loMgkt1HKzTjXz9YrWqnq1BiBES4Bxpe3GurbfBPZjOvNiQkfi9bbYLglkf5MzdST7++JItuiLcsyvTkKeo5ZFDmYmp7dlmpot3yoK01ym2ZWMoYhDJZoTqLeBpXP/Z',
    'base64',
  ),
);
const text = (s: string) => new TextEncoder().encode(s);
const segment = (marker: number, body: Uint8Array) =>
  new Uint8Array([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]);
/** The picture with more put in after its start, and at its end. */
const withMore = (first: Uint8Array[], last = new Uint8Array()) =>
  new Uint8Array([...JPEG.slice(0, 2), ...first.flatMap((s) => [...s]), ...JPEG.slice(2), ...last]);
const url = (b: Uint8Array) => PICTURE_START + Buffer.from(b).toString('base64');
const plain = cleanJpeg(JPEG)!;

test('where it was taken, comments and what follows the end are left out', () => {
  assert.ok(plain.length > 100);
  assert.deepEqual(cleanJpeg(plain), plain, 'nothing more to clean');
  const taken = withMore(
    [
      segment(0xe1, text('Exif GPS 61.6 8.3')),
      segment(0xe2, text('ICC')),
      segment(0xed, text('IPTC')),
      segment(0xfe, text('Ada')),
    ],
    text('<script>'),
  );
  assert.deepEqual(cleanJpeg(taken), plain);
});

test('what is not a small, whole JPEG is refused', () => {
  assert.equal(cleanJpeg(text('<svg onload="x">')), undefined);
  assert.equal(cleanJpeg(new Uint8Array()), undefined);
  for (let n = 0; n < plain.length; n++) assert.equal(cleanJpeg(plain.slice(0, n)), undefined, `cut at ${n}`);
  const large = plain.slice(),
    frame = large.findIndex((b, i) => b === 0xff && large[i + 1]! >= 0xc0 && large[i + 1]! <= 0xc2);
  large[frame + 7] = 0x40; // 16 400 across
  assert.equal(cleanJpeg(large), undefined);
});

test('a picture is kept clean, replaces the symbol, and is in the export', async () => {
  const s = server(),
    ada = await s.signIn('ada@example.test');
  const set = (avatar: unknown) => s.call('/profile', { body: { avatar }, headers: ada });
  await set({ symbol: 'ski', colour: 'blue' });
  const kept = { avatar: { picture: url(plain) } };
  assert.deepEqual((await set({ picture: url(withMore([segment(0xe1, text('GPS'))])) })).body, kept);
  assert.deepEqual((await s.call('/export', { body: {}, headers: ada })).body.profile, kept);
  for (const picture of [url(text('not a picture')), url(JPEG.slice(0, 200))]) {
    const res = await set({ picture });
    assert.deepEqual([res.status, res.body.code], [400, 'PICTURE_INVALID']);
  }
  for (const picture of ['https://x.test/a.jpg', 'data:image/svg+xml;base64,AAAA', `${PICTURE_START}"><x`])
    assert.equal((await set({ picture })).status, 400);
  assert.equal((await set({ picture: PICTURE_START + 'A'.repeat(PICTURE.length + 2000) })).status, 413);
  assert.deepEqual((await s.call('/profile', { body: {}, headers: ada })).body, kept, 'as it was');
  const drawn = { avatar: { symbol: 'fish', colour: 'red' } };
  assert.deepEqual((await set(drawn.avatar)).body, drawn);
});
