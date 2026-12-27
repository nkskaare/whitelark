// Places people are told to keep out of (docs/PLAN-sharing.md, "Closed areas"): nature reserves closed while birds
// breed, wildlife zones closed in winter. What a source says of a place, and which of them a route goes through. Never
// an answer to whether a route is allowed: no source has every ban, and the rules have exceptions only people can read.
import type { BBox, LatLon } from './domain';
import { pointInRing } from './grid';
import { densify, distanceM } from './route';
import type { Activity } from './routeLibrary';

/** From a day to a day, both in it, each year; may go over New Year. */
export type ClosedSeason = { from: [month: number, day: number]; to: [month: number, day: number] };

export type ClosedArea = {
  /** `<source>:<its id there>`. */
  id: string;
  name: string;
  /** False: people are asked to keep out, not told to. */
  binding: boolean;
  /** When. Empty: the source has it only in words (`when`), if at all. */
  seasons: ClosedSeason[];
  /** When, in the source's own words, where they are not plain dates. Never translated. */
  when?: string;
  /** Closed only to people on skis, snowshoes and the like. */
  snowOnly?: boolean;
  /** The rule and its exceptions, in the source's own words. Never translated. */
  rule?: string;
  /** Where to read more. */
  url?: string;
  /** Polygons, each its outline and then its holes, as [longitude, latitude]. */
  shape: [number, number][][][];
};

/** What a source has in a box. */
export type ClosedAnswer = {
  areas: ClosedArea[];
  /** The ways one may take through them, where the source draws them. */
  ways: LatLon[][];
};

/** Port: closed areas, live. One adapter per upstream API. */
export interface ClosedSource {
  readonly id: string;
  /** Every area that touches the box, whole. */
  inBox(q: { box: BBox; signal?: AbortSignal }): Promise<ClosedAnswer>;
}

const SNOW: Activity[] = ['ski-tour', 'ski-track', 'snowshoe'];
/** Crossing less than this is taken for two maps that disagree on where the border is. */
const LEAST_M = 30;
/** This near a way one may take is on it: drawn by hand, or a GPS among trees. */
const ON_WAY_M = 40;
const STEP_M = 20;

/** The months with a day in the season, 1–12. */
export function seasonMonths({ from: [m0, d0], to: [m1, d1] }: ClosedSeason): number[] {
  // Such as 15 August to 14 August.
  if (m0 === m1 && d1 < d0) return Array.from({ length: 12 }, (_, i) => i + 1);
  return Array.from({ length: ((m1 - m0 + 12) % 12) + 1 }, (_, i) => ((m0 - 1 + i) % 12) + 1);
}
export const wholeYear = ({ from, to }: ClosedSeason) => `${from}` === '1,1' && `${to}` === '12,31';

const boxOf = (shape: ClosedArea['shape']): BBox => {
  const box = { south: 90, west: 180, north: -90, east: -180 };
  for (const [outline] of shape)
    for (const [lon, lat] of outline) {
      box.south = Math.min(box.south, lat);
      box.north = Math.max(box.north, lat);
      box.west = Math.min(box.west, lon);
      box.east = Math.max(box.east, lon);
    }
  return box;
};
const inside = (shape: ClosedArea['shape'], { lat, lon }: LatLon) =>
  shape.some(([outline, ...holes]) => pointInRing(lon, lat, outline) && !holes.some((h) => pointInRing(lon, lat, h)));

/** Metres from a point to a line, on a flat map around the point. */
function awayFrom(p: LatLon, line: LatLon[]): number {
  const kx = 111_320 * Math.cos((p.lat * Math.PI) / 180),
    ky = 110_574;
  let least = Infinity;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1].lon - p.lon) * kx,
      ay = (line[i - 1].lat - p.lat) * ky,
      dx = (line[i].lon - p.lon) * kx - ax,
      dy = (line[i].lat - p.lat) * ky - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    least = Math.min(least, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return least;
}

/**
 * The areas a route goes through off the ways that are open, in the order it meets them. `months`: when it is good;
 * those closed only at other times are left out. With no months, or no dates, an area counts.
 */
export function closedOnRoute(
  line: LatLon[],
  { areas, ways }: ClosedAnswer,
  { months = [], activity }: { months?: number[]; activity?: Activity } = {},
): ClosedArea[] {
  const at = densify(line, STEP_M, 20_000);
  const open = new Map<number, boolean>();
  const onWay = (i: number) => {
    if (!open.has(i))
      open.set(
        i,
        ways.some((w) => awayFrom(at[i], w) <= ON_WAY_M),
      );
    return open.get(i)!;
  };
  return areas
    .flatMap((area) => {
      if (area.snowOnly && activity && !SNOW.includes(activity)) return [];
      if (
        months.length &&
        area.seasons.length &&
        !area.seasons.some((s) => seasonMonths(s).some((m) => months.includes(m)))
      )
        return [];
      const box = boxOf(area.shape);
      let first = -1,
        metres = 0;
      at.forEach((p, i) => {
        if (p.lat < box.south || p.lat > box.north || p.lon < box.west || p.lon > box.east) return;
        if (!inside(area.shape, p) || onWay(i)) return;
        if (first < 0) first = i;
        metres += i ? distanceM(at[i - 1], p) : 0;
      });
      return metres >= LEAST_M ? [{ area, first }] : [];
    })
    .sort((a, b) => a.first - b.first)
    .map(({ area }) => area);
}

/** Several squares' answers as one: an area over a border is in both. */
export const joinClosed = (answers: ClosedAnswer[]): ClosedAnswer => ({
  areas: [...new Map(answers.flatMap((a) => a.areas).map((a) => [a.id, a])).values()],
  ways: answers.flatMap((a) => a.ways),
});
