// An uploaded picture, cleaned before it is kept. The app has already made it small and new (apps/app/src/account/picture.ts), but a
// caller can send anything: this lets through one JPEG, without where or with what it was taken.
import { PICTURE, PICTURE_START } from '@whitelark/core/src/profile';

/** Marker segments that only draw the picture: tables, frame, scan, restart interval, and Adobe's (how colours are written). */
const DRAWS = new Set([0xc0, 0xc1, 0xc2, 0xc4, 0xdb, 0xdd, 0xda, 0xe0, 0xee]);

/** The JPEG with nothing but what draws it: no EXIF, comments or anything after its end. Undefined when it isn't a whole one, at most `side` pixels each way. */
export function cleanJpeg(b: Uint8Array, side: number = PICTURE.side): Uint8Array | undefined {
  if (b[0] !== 0xff || b[1] !== 0xd8) return;
  const parts = [b.subarray(0, 2)];
  let framed = false,
    scanned = false;
  for (let i = 2; i + 1 < b.length; ) {
    if (b[i] !== 0xff) return;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i++; // padding
      continue;
    }
    if (marker === 0xd9) {
      if (!framed || !scanned) return;
      parts.push(b.subarray(i, i + 2));
      return joined(parts);
    }
    if (i + 4 > b.length) return;
    const length = (b[i + 2]! << 8) | b[i + 3]!;
    let end = i + 2 + length;
    if (length < 2 || end > b.length) return;
    if (marker >= 0xc0 && marker <= 0xc2) {
      if (framed || length < 8) return;
      const height = (b[i + 5]! << 8) | b[i + 6]!,
        width = (b[i + 7]! << 8) | b[i + 8]!;
      if (!height || !width || height > side || width > side) return;
      framed = true;
    }
    if (marker === 0xda) {
      if (!framed) return;
      scanned = true;
      // The scan runs until a marker that isn't part of it: FF 00 is a plain FF, D0 to D7 are its own.
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && (b[end + 1]! & 0xf8) !== 0xd0)) end++;
    }
    if (DRAWS.has(marker)) parts.push(b.subarray(i, end));
    else if (!((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe)) return;
    i = end;
  }
}

function joined(parts: Uint8Array[]) {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

/** The same for the picture as it is sent and kept, a data URL. */
export function cleanPicture(url: string): string | undefined {
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(url.slice(PICTURE_START.length)), (c) => c.charCodeAt(0));
  } catch {
    return;
  }
  const clean = cleanJpeg(bytes);
  if (!clean) return;
  let text = '';
  for (const n of clean) text += String.fromCharCode(n);
  return PICTURE_START + btoa(text);
}
