// What a camera writes in a photo (EXIF) that places it on a route: where, which way it pointed, and when. Read on the
// device from the original, which goes no further (docs/PLAN-route-photos.md). JPEG, HEIC, PNG and WebP all hold the same
// block, so it is looked for by its first bytes instead of reading each format.
import type { LatLon } from '@whitelark/core';

export type PhotoFacts = {
  at?: LatLon;
  /** Degrees from north. */
  heading?: number;
  /** The camera's clock, as if it were UTC: only good for the order. */
  taken?: number;
};

const IFD_EXIF = 0x8769,
  IFD_GPS = 0x8825,
  TAKEN = 0x9003;
/** In the GPS part. */
const LAT_REF = 1,
  LAT = 2,
  LON_REF = 3,
  LON = 4,
  HEADING = 17;
const ASCII = 2,
  LONG = 4,
  RATIONAL = 5;

type Entry = { type: number; count: number; at: number };

/** The parts of a TIFF block: numbers either way round, and addresses counted from its start. */
function tiff(b: DataView) {
  const little = b.getUint16(0) === 0x4949;
  const u16 = (at: number) => b.getUint16(at, little),
    u32 = (at: number) => b.getUint32(at, little);
  const entries = (at: number) => {
    const found = new Map<number, Entry>();
    for (let i = 0, n = u16(at); i < n; i++) {
      const e = at + 2 + i * 12,
        type = u16(e + 2),
        count = u32(e + 4);
      // Up to four bytes stand in the entry itself, more of them elsewhere.
      const size = count * ({ [ASCII]: 1, 7: 1, 3: 2, [RATIONAL]: 8, 10: 8 }[type] ?? (type === 1 ? 1 : 4));
      found.set(u16(e), { type, count, at: size > 4 ? u32(e + 8) : e + 8 });
    }
    return found;
  };
  return {
    first: () => entries(u32(4)),
    part: (e?: Entry) => (e?.type === LONG ? entries(u32(e.at)) : undefined),
    text: (e?: Entry) =>
      e?.type === ASCII
        ? Array.from({ length: Math.min(e.count, 64) }, (_, i) => String.fromCharCode(b.getUint8(e.at + i)))
            .join('')
            .replace(/\0.*$/s, '')
        : '',
    numbers: (e?: Entry) =>
      e?.type === RATIONAL
        ? Array.from({ length: Math.min(e.count, 3) }, (_, i) => u32(e.at + i * 8) / u32(e.at + i * 8 + 4))
        : [],
  };
}

/** Where the block starts: "Exif", two zeros, then the mark of a TIFF; in WebP and PNG after their chunk's name. */
function blockAt(b: Uint8Array): number | undefined {
  const isTiff = (i: number) =>
    (b[i] === 0x49 && b[i + 1] === 0x49 && b[i + 2] === 42 && b[i + 3] === 0) ||
    (b[i] === 0x4d && b[i + 1] === 0x4d && b[i + 2] === 0 && b[i + 3] === 42);
  for (let i = b.indexOf(0x78); i > 0; i = b.indexOf(0x78, i + 1)) {
    const word = String.fromCharCode(b[i - 1], b[i], b[i + 1], b[i + 2]);
    if (word === 'Exif' && b[i + 3] === 0 && b[i + 4] === 0 && isTiff(i + 5)) return i + 5;
  }
  // "eXIf" (PNG) and "EXIF" with its length (WebP).
  for (let i = b.indexOf(0x58); i > 0; i = b.indexOf(0x58, i + 1)) {
    const word = String.fromCharCode(b[i - 1], b[i], b[i + 1], b[i + 2]);
    if (word === 'eXIf' && isTiff(i + 3)) return i + 3;
    if (word === 'EXIF' && isTiff(i + 7)) return i + 7;
  }
}

/** Nothing of what isn't there or makes no sense: a phone may have put zeros where the place was. */
export function photoFacts(bytes: Uint8Array): PhotoFacts {
  const from = blockAt(bytes),
    facts: PhotoFacts = {};
  if (from === undefined) return facts;
  try {
    const t = tiff(new DataView(bytes.buffer, bytes.byteOffset + from, bytes.byteLength - from));
    const first = t.first();
    const when = t
      .text(t.part(first.get(IFD_EXIF))?.get(TAKEN))
      .match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/)
      ?.slice(1)
      .map(Number);
    if (when?.[0]) facts.taken = Date.UTC(when[0], when[1] - 1, when[2], when[3], when[4], when[5]);
    const gps = t.part(first.get(IFD_GPS));
    if (!gps) return facts;
    const degrees = (value: number, ref: number, below: string) => {
      const [d, m = 0, s = 0] = t.numbers(gps.get(value));
      return (d + m / 60 + s / 3600) * (t.text(gps.get(ref)).startsWith(below) ? -1 : 1);
    };
    const lat = degrees(LAT, LAT_REF, 'S'),
      lon = degrees(LON, LON_REF, 'W');
    if (Math.abs(lat) <= 85 && Math.abs(lon) <= 180 && (lat || lon)) {
      facts.at = { lat, lon };
      const [heading] = t.numbers(gps.get(HEADING));
      if (heading >= 0 && heading <= 360) facts.heading = Math.round(heading) % 360;
    }
  } catch {
    // Cut short or not what it says: what was read before counts.
  }
  return facts;
}
