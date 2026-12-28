// The EXIF block a camera writes, made by hand in both byte orders and put where each format has it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoFacts } from '../src/route/exif';

type Field = [tag: number, type: number, value: string | number | number[]];

/** A TIFF block with these fields in its EXIF and GPS parts. */
function block(little: boolean, exif: Field[], gps: Field[]): Uint8Array {
  const b = new DataView(new ArrayBuffer(2000));
  let free = 600;
  b.setUint16(0, little ? 0x4949 : 0x4d4d);
  b.setUint16(2, 42, little);
  b.setUint32(4, 8, little);
  const write = (at: number, fields: Field[]) => {
    b.setUint16(at, fields.length, little);
    fields.forEach(([tag, type, value], i) => {
      const e = at + 2 + i * 12;
      b.setUint16(e, tag, little);
      b.setUint16(e + 2, type, little);
      if (typeof value === 'number') {
        b.setUint32(e + 4, 1, little);
        b.setUint32(e + 8, value, little);
        return;
      }
      const count = typeof value === 'string' ? value.length + 1 : value.length / 2;
      b.setUint32(e + 4, count, little);
      let to = e + 8;
      if (typeof value !== 'string' || count > 4) {
        b.setUint32(e + 8, free, little);
        to = free;
        free += 100;
      }
      if (typeof value === 'string') [...value].forEach((c, k) => b.setUint8(to + k, c.charCodeAt(0)));
      else value.forEach((n, k) => b.setUint32(to + k * 4, n, little));
    });
  };
  write(8, [
    [0x8769, 4, 100],
    [0x8825, 4, 300],
  ]);
  write(100, exif);
  write(300, gps);
  return new Uint8Array(b.buffer);
}
const bytes = (...parts: (string | Uint8Array)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : [...p])));

const TAKEN: Field[] = [[0x9003, 2, '2026:04:12 11:30:05']];
const place = (ref = 'N', east = 'E'): Field[] => [
  [1, 2, ref],
  [2, 5, [61, 1, 38, 1, 1044, 100]],
  [3, 2, east],
  [4, 5, [8, 1, 18, 1, 4500, 100]],
  [17, 5, [27050, 100]],
];

test('place, direction and time, in either byte order and in each format', () => {
  for (const little of [true, false]) {
    const b = block(little, TAKEN, place());
    for (const file of [
      bytes('\xff\xd8\xff\xe1\x08\0Exif\0\0', b, '\xff\xd9'),
      bytes('RIFF....WEBPVP8X', 'EXIF\xd0\x07\0\0', b),
      bytes('\x89PNG....eXIf', b),
    ]) {
      const f = photoFacts(file);
      assert.ok(Math.abs(f.at!.lat - 61.6362333) < 1e-6 && Math.abs(f.at!.lon - 8.3125) < 1e-6);
      assert.equal(f.heading, 271);
      assert.equal(f.taken, Date.UTC(2026, 3, 12, 11, 30, 5));
    }
  }
});

test('south and west are below zero', () => {
  const { at } = photoFacts(bytes('..Exif\0\0', block(true, [], place('S', 'W'))));
  assert.ok(at!.lat < -61 && at!.lon < -8);
});

test('a place wiped to zeros is none; nor is there one in a photo without the block, or one cut short', () => {
  const wiped: Field[] = [
    [1, 2, 'N'],
    [2, 5, [0, 1, 0, 1, 0, 1]],
    [3, 2, 'E'],
    [4, 5, [0, 1, 0, 1, 0, 1]],
  ];
  assert.deepEqual(Object.keys(photoFacts(bytes('..Exif\0\0', block(true, TAKEN, wiped)))), ['taken']);
  const empty: Field[] = [
    [2, 5, [0, 0, 0, 0, 0, 0]],
    [4, 5, [0, 0, 0, 0, 0, 0]],
  ];
  assert.equal(photoFacts(bytes('..Exif\0\0', block(true, [], empty))).at, undefined);
  assert.deepEqual(photoFacts(bytes('\xff\xd8 no block, an x or X though \xff\xd9')), {});
  const whole = bytes('..Exif\0\0', block(true, TAKEN, place()));
  for (let n = 0; n < whole.length; n += 7) photoFacts(whole.subarray(0, n));
  assert.deepEqual(photoFacts(new Uint8Array()), {});
});
