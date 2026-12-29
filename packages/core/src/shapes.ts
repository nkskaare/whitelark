// The shape library (docs/PLAN-footprints.md): named polygons that footprints and build areas are made of. Today the
// countries' outlines (outlines.ts, from Natural Earth); models' domains and drawn build areas come later. Pure
// geometry on rings of [lon, lat]: is a place inside, how far from the edge, where a box (a map tile) lies against it.
import type { BBox, LatLon } from './domain';
import { pointInRing } from './grid';
import { ALPS_RING } from './drawn';
import { COUNTRY_OUTLINES } from './maps/outlines';

export type Shape = {
  id: string;
  name: string;
  /** Rings of [lon, lat]. Lakes come as rings of their own and count as land. */
  rings: [number, number][][];
};

const ringBox = (ring: [number, number][]): BBox => ({
  south: Math.min(...ring.map((q) => q[1])),
  north: Math.max(...ring.map((q) => q[1])),
  west: Math.min(...ring.map((q) => q[0])),
  east: Math.max(...ring.map((q) => q[0])),
});

/**
 * The countries a place is put in (`countryAt`), by their ids (ISO 3166 alpha-2, lower case), in the order a place is
 * looked for in them: a sources matter (France is one, Italy not yet). Their outlines, and every other country's a map
 * is cut at, are defined in the maps' country folders (maps/<country>/outline.ts).
 */
const COUNTRY_IDS = ['no', 'se', 'ch', 'at', 'fr'];

export const COUNTRIES: Shape[] = COUNTRY_IDS.map((id) => COUNTRY_OUTLINES.find((o) => o.id === id)!);

/**
 * Shapes in the library that are not (yet) countries a place is put in: footprints and build areas may use them.
 * The other countries' outlines (Italy's: IGMI's map is cut at it), and the Alps we drew (drawn.ts) for the `alps`
 * build area.
 */
const OTHER_SHAPES: Shape[] = [
  ...COUNTRY_OUTLINES.filter((o) => !COUNTRY_IDS.includes(o.id)),
  { id: 'alps', name: 'The Alps', rings: [ALPS_RING] },
];

/** A shape's box: what the builder fetches a model over, for a build area drawn as a shape. */
export function shapeBox(s: Shape): BBox {
  const boxes = s.rings.map(ringBox);
  return {
    south: Math.min(...boxes.map((b) => b.south)),
    west: Math.min(...boxes.map((b) => b.west)),
    north: Math.max(...boxes.map((b) => b.north)),
    east: Math.max(...boxes.map((b) => b.east)),
  };
}

const BY_ID = new Map([...COUNTRIES, ...OTHER_SHAPES].map((s) => [s.id, s]));
/** A shape by its id; throws for an unknown one (a typo in the catalog should fail loudly, in the tests). */
export function shape(id: string): Shape {
  const s = BY_ID.get(id);
  if (!s) throw new Error(`No shape called ${id}`);
  return s;
}

/** Each ring with its box, so most rings are passed over without the full test. */
const boxedRings = new WeakMap<Shape, { box: BBox; ring: [number, number][] }[]>();
function ringsOf(s: Shape) {
  let rings = boxedRings.get(s);
  if (!rings) boxedRings.set(s, (rings = s.rings.map((ring) => ({ box: ringBox(ring), ring }))));
  return rings;
}

const inBox = (p: LatLon, b: BBox) => p.lat >= b.south && p.lat <= b.north && p.lon >= b.west && p.lon <= b.east;

/** Is the place inside the shape? */
export const inShape = (s: Shape, p: LatLon): boolean =>
  ringsOf(s).some(({ box, ring }) => inBox(p, box) && pointInRing(p.lon, p.lat, ring));

/** A box grown by `km` on every side. */
export const growBox = (b: BBox, km: number): BBox => grown(b, km);
function grown(b: BBox, km: number): BBox {
  const mid = (b.south + b.north) / 2;
  const dLat = km / 110.57,
    dLon = km / Math.max(111.32 * Math.cos((mid * Math.PI) / 180), 1);
  return { south: b.south - dLat, north: b.north + dLat, west: b.west - dLon, east: b.east + dLon };
}
const meets = (a: BBox, b: BBox) => !(a.north < b.south || a.south > b.north || a.east < b.west || a.west > b.east);

/**
 * Is the box, grown by `marginKm` on every side, wholly inside the shape? Its centre is inside and no edge of the
 * shape touches the grown box. For skipping map tiles another map fills: the margin covers the outline's coarseness.
 */
export function boxInShape(s: Shape, b: BBox, marginKm: number): boolean {
  if (!inShape(s, { lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2 })) return false;
  const g = grown(b, marginKm);
  for (const { box, ring } of ringsOf(s)) {
    if (!meets(box, g)) continue;
    for (let i = 0; i + 1 < ring.length; i++) if (segmentMeetsBox(ring[i], ring[i + 1], g)) return false;
  }
  return true;
}

/**
 * Where a box (a map tile) lies against the shape grown by `growKm` (shrunk, when negative): wholly inside, wholly
 * outside, or across its edge. For drawing a map only inside its footprint (the map's mask): inside, the tile is drawn
 * as it is; outside, not fetched; across, clipped.
 */
export function boxAgainstShape(s: Shape, b: BBox, growKm: number): 'inside' | 'outside' | 'edge' {
  if (boxInShape(s, b, Math.max(0, -growKm))) return 'inside';
  const g = grown(b, Math.max(0, growKm)); // shrunk: outside the outline is outside
  for (const { box, ring } of ringsOf(s)) {
    if (!meets(box, g)) continue;
    for (let i = 0; i + 1 < ring.length; i++) if (segmentMeetsBox(ring[i], ring[i + 1], g)) return 'edge';
  }
  // No edge near: the box is wholly inside or wholly outside, as its centre.
  return inShape(s, { lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2 }) ? 'inside' : 'outside';
}

/** Does the segment a–b ([lon, lat]) touch the box? Liang–Barsky clipping. */
function segmentMeetsBox(a: [number, number], b: [number, number], g: BBox): boolean {
  // Most segments lie wholly to one side: told at once, as a pack's plan asks this millions of times.
  if (a[0] < g.west && b[0] < g.west) return false;
  if (a[0] > g.east && b[0] > g.east) return false;
  if (a[1] < g.south && b[1] < g.south) return false;
  if (a[1] > g.north && b[1] > g.north) return false;
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  let t0 = 0,
    t1 = 1;
  for (const [p, q] of [
    [-dx, a[0] - g.west],
    [dx, g.east - a[0]],
    [-dy, a[1] - g.south],
    [dy, g.north - a[1]],
  ]) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return true;
}

type Segment = [[number, number], [number, number]];

/** The edges of some shapes that touch a box: all there is to measure a distance to from inside it. */
export function segmentsNear(shapes: Shape[], b: BBox): Segment[] {
  const out: Segment[] = [];
  for (const s of shapes)
    for (const { box, ring } of ringsOf(s)) {
      if (!meets(box, b)) continue;
      for (let i = 0; i + 1 < ring.length; i++)
        if (segmentMeetsBox(ring[i], ring[i + 1], b)) out.push([ring[i], ring[i + 1]]);
    }
  return out;
}

/** Km from a place to the nearest of these edges (Infinity for none); equirectangular, fine for tens of km. */
export function kmToNearest(segments: Segment[], p: LatLon): number {
  const kx = 111.32 * Math.cos((p.lat * Math.PI) / 180);
  let best = Infinity;
  for (const [a, b] of segments) best = Math.min(best, kmToSegment(a, b, p, kx));
  return best;
}

function kmToSegment(a: [number, number], b: [number, number], p: LatLon, kx: number): number {
  const ky = 110.57;
  const ax = (a[0] - p.lon) * kx,
    ay = (a[1] - p.lat) * ky;
  const dx = (b[0] - p.lon) * kx - ax,
    dy = (b[1] - p.lat) * ky - ay,
    l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/**
 * Distance in km from a place to the shape's edge, looking no further than `within` (Infinity past it). An
 * equirectangular approximation: fine at these distances.
 */
export function kmToShape(s: Shape, p: LatLon, within: number): number {
  const kx = 111.32 * Math.cos((p.lat * Math.PI) / 180),
    ky = 110.57;
  const dLat = within / ky,
    dLon = within / Math.max(kx, 1);
  let best = Infinity;
  for (const { box, ring } of ringsOf(s)) {
    if (p.lat < box.south - dLat || p.lat > box.north + dLat || p.lon < box.west - dLon || p.lon > box.east + dLon)
      continue;
    for (let i = 0; i + 1 < ring.length; i++) best = Math.min(best, kmToSegment(ring[i], ring[i + 1], p, kx));
  }
  return best;
}

/**
 * Is the place inside the shape grown by `growKm`? Negative: inside, and at least that far from the edge. The test
 * for a map's footprint (basemaps.ts).
 */
export function inShapeGrown(s: Shape, p: LatLon, growKm: number): boolean {
  if (growKm === 0) return inShape(s, p);
  if (growKm < 0) return inShape(s, p) && kmToShape(s, p, -growKm) > -growKm;
  return inShape(s, p) || kmToShape(s, p, growKm) <= growKm;
}

/** How far outside an outline a place still belongs to the country: the coast at 1:10 m misses towns and skerries. */
export const NEAR_KM = 10;

/**
 * The one country a place belongs to: the one whose outline it is inside, else the one whose outline is nearest within
 * NEAR_KM (a coastal town, a skerry, the fjord); none outside all of them. Footprints made of countries use this, so
 * two never overlap at a border.
 */
export function countryAt(p: LatLon): string | undefined {
  const inside = COUNTRIES.find((s) => inShape(s, p));
  if (inside) return inside.id;
  let best: string | undefined,
    bestKm = NEAR_KM;
  for (const s of COUNTRIES) {
    const km = kmToShape(s, p, NEAR_KM);
    if (km <= bestKm) {
      best = s.id;
      bestKm = km;
    }
  }
  return best;
}
