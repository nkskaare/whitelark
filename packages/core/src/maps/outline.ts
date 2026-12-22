// A country's outline, as a map defines it (each country's `outline.ts`): which of Natural Earth's countries it is made
// of (or whose code the script finds it by: Austria's comes from BEV), how finely, and the rings, from outlines.ts (written by scripts/outlines.ts from these definitions).
import { OUTLINES } from '../outlines';
import type { Shape } from '../shapes';

export type Outline = Shape & {
  /** Natural Earth's Admin 0 codes (ADM0_A3) the outline joins: France with Monaco, Italy with San Marino. */
  naturalEarth: string[];
  /** Douglas–Peucker tolerance in degrees: 0.005 (about 500 m) where two national maps meet in Auto, else 0.015. Finer
   *  only for a source that is (Austria's). */
  tolerance: number;
  /** Made from the data of our own map of the country (BEV's, IGN's, IGMI's and Lantmäteriet's borders), so the map's ground ends within the
   *  tolerance of it. Natural Earth's borders are off by up to 3 km. */
  fromMapData?: true;
  /** Only the rings inside this box [west, south, east, north]: France in Europe, not its overseas parts. */
  keep?: [number, number, number, number];
};

const inside = (ring: [number, number][], b?: [number, number, number, number]) =>
  !b || ring.every(([x, y]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);

/** An outline from Natural Earth, its rings read from outlines.ts (none until the script has written them). */
export function naturalEarth(o: Omit<Outline, 'rings'>): Outline {
  return { ...o, rings: (OUTLINES[o.id] ?? []).filter((r) => inside(r, o.keep)) };
}
