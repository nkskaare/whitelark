// Photos along a route (docs/PLAN-route-photos.md): what is known of one, and where on the line it belongs. Pure: the
// pictures themselves are the app's (apps/app/src/route/photoStore.ts).
import type { LatLon } from './domain';
import { distanceM } from './route';

export type RoutePhoto = {
  id: string;
  caption?: string;
  /** Where it was taken, or was put by hand. */
  at?: LatLon;
  /** Where the line passes the same place more than once: metres along it, near the pass it was put on by hand. */
  pass?: number;
  /** Where the camera pointed, in degrees from north. */
  heading?: number;
  /** By the camera's clock, in ms. Only for the order; never for others to see. */
  taken?: number;
  /** Of the large picture, in pixels. */
  width: number;
  height: number;
};

/** `large`, `small`: pixels on the long side. */
export const PHOTO_LIMITS = { route: 20, caption: 200, large: 1600, small: 320 } as const;

/** Nearer the line than this, a photo is on it. */
export const PHOTO_NEAR_M = 100;
/** Farther than this, it is likely from another trip. */
export const PHOTO_FAR_M = 2000;

/** One time the line goes by a place: its nearest point, metres along the line, and metres from it. */
export type Pass = { at: LatLon; d: number; off: number };

/** Each time the line comes within `near` metres, in the line's order; its nearest point alone when it never does. */
export function passesOf(line: LatLon[], p: LatLon, near = PHOTO_NEAR_M): Pass[] {
  const kx = 111_195 * Math.cos((p.lat * Math.PI) / 180),
    ky = 111_195;
  const passes: Pass[] = [];
  let best: Pass | undefined,
    pass: Pass | undefined,
    along = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i];
    const ax = (a.lon - p.lon) * kx,
      ay = (a.lat - p.lat) * ky,
      dx = (b.lon - a.lon) * kx,
      dy = (b.lat - a.lat) * ky;
    const len2 = dx * dx + dy * dy,
      f = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const off = Math.hypot(ax + f * dx, ay + f * dy),
      length = distanceM(a, b);
    const here: Pass = {
      at: { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f },
      d: along + length * f,
      off,
    };
    along += length;
    if (!best || off < best.off) best = here;
    // The line leaves and comes back between two points of its own too: then this piece begins or ends far away.
    if (pass && Math.hypot(ax, ay) > near) {
      passes.push(pass);
      pass = undefined;
    }
    if (off <= near && (!pass || off < pass.off)) pass = here;
  }
  if (pass) passes.push(pass);
  return passes.length ? passes : best ? [best] : [];
}

/** A photo with its spot on the map; `d`: metres along the line, for one that is on it. */
export type PlacedPhoto<P extends RoutePhoto> = { photo: P; at?: LatLon; d?: number };

/**
 * The photos in the order of the route, those without a place last. Where the line passes a photo twice (up and down
 * the same track), it takes the pass it was put on by hand, else the first one after the photo taken before it.
 */
export function photosAlong<P extends RoutePhoto>(line: LatLon[], photos: P[]): PlacedPhoto<P>[] {
  const byTime = [...photos].sort((a, b) => (a.taken ?? Infinity) - (b.taken ?? Infinity) || 0);
  let last = 0;
  const placed = byTime.map((photo) => {
    const passes = photo.at ? passesOf(line, photo.at) : [];
    if (!passes.length) return { photo, at: photo.at, sort: Infinity };
    const { pass } = photo;
    const mine =
      pass !== undefined
        ? passes.reduce((a, b) => (Math.abs(b.d - pass) < Math.abs(a.d - pass) ? b : a))
        : // Two photos of one place may lie a little out of order.
          (photo.taken !== undefined && passes.find((x) => x.d >= last - PHOTO_NEAR_M)) || passes[0];
    if (photo.taken !== undefined) last = mine.d;
    return mine.off <= PHOTO_NEAR_M
      ? { photo, at: mine.at, d: mine.d, sort: mine.d }
      : { photo, at: photo.at, sort: mine.d };
  });
  return placed
    .sort((a, b) => (a.sort === b.sort ? 0 : a.sort - b.sort))
    .map(({ photo, at, d }) => ({ photo, ...(at && { at }), ...(d !== undefined && { d }) }));
}

// ---- On a server (services/accounts/src/photos.ts), where one is set up for it ----

/** `waiting` until the scanner, a program of its own, has looked at it. Only `clear` ones may ever be shown to others. */
export type PhotoState = 'waiting' | 'clear' | 'refused';

/** What the server is told of a photo: never when it was taken. */
export type PhotoFacts = Omit<RoutePhoto, 'id' | 'taken'>;
/** One of the user's own, as the server has it. `route`: the user's route it is on. */
export type StoredPhoto = PhotoFacts & { id: string; route: string; state: PhotoState };

/** Bytes: of each picture, and of all in one account. */
export const PHOTO_BYTES = { large: 2_000_000, small: 100_000, account: 200_000_000 } as const;

/** What came over the network, with nothing but the fields we know; undefined when it isn't what is known of a photo. */
export function readPhotoFacts(v: unknown): PhotoFacts | undefined {
  if (typeof v !== 'object' || v === null) return;
  const { caption, at, pass, heading, width, height } = v as Record<string, unknown>;
  const within = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && n >= min && n <= max;
  const side = (n: unknown): n is number => Number.isInteger(n) && within(n, 1, PHOTO_LIMITS.large);
  if (!side(width) || !side(height)) return;
  if (caption !== undefined && (typeof caption !== 'string' || caption.length > PHOTO_LIMITS.caption)) return;
  if (pass !== undefined && !within(pass, 0, 1e8)) return;
  if (heading !== undefined && !within(heading, 0, 360)) return;
  let place: LatLon | undefined;
  if (at !== undefined) {
    const { lat, lon } = (at ?? {}) as Record<string, unknown>;
    if (!within(lat, -90, 90) || !within(lon, -180, 180)) return;
    place = { lat, lon };
  }
  return {
    ...(caption && { caption }),
    ...(place && { at: place }),
    ...(pass !== undefined && { pass }),
    ...(heading !== undefined && { heading }),
    width,
    height,
  };
}
