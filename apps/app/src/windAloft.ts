// Wind aloft for the 3D wind view, drawn the way the wind direction setting says (arrows, barbs or particles):
// - symbols (arrows, barbs) at fixed altitudes over the grid cells, inside the chosen altitude band: one column for
//   every ALOFT_EVERY × ALOFT_EVERY ground arrows (thinned the same way as the map zooms out), kept only if the
//   terrain under their whole length (tail, middle, tip) is at least CLEAR metres below them. Their size is in screen
//   pixels, as the ground arrows' (map/windGlyph.ts), and they reach only so far from the map's centre
//   (map/windAloftLayer.ts);
// - the field particles drift in: the wind per altitude and cell, and the ground, so a particle that comes within
//   CLEAR of the terrain starts again elsewhere.
import { useEffect, useMemo, useState } from 'react';
import {
  gridCellCoord,
  windAloftAt,
  type AloftArrow,
  type BBox,
  type GridGeometry,
  type WeatherGrid,
} from '@whitelark/core';
import { elevationSampler } from './map/analysisProtocol';

/** Altitudes drawn (m above sea level). */
export const ALOFT_ALTITUDES = [1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000];
/** How far above the terrain wind is drawn (m). */
export const ALOFT_CLEAR = 150;
const M_PER_DEG = 111320;
/**
 * The altitudes that get symbols: at most three, spread over the band (its lowest, middle and highest), so they don't
 * stack into walls. A narrower band shows the ones in it. Particles use every altitude in the band.
 */
export function symbolAltitudes(alts: number[]) {
  return alts.length <= 3 ? alts : [alts[0], alts[Math.round((alts.length - 1) / 2)], alts[alts.length - 1]];
}
/** Ground arrows at least this far apart on screen (px; the longest is 38): every 2nd, 4th… cell when zoomed out. */
export const GROUND_GAP_PX = 48;
/** One 3D column for every this many ground arrows each way. */
export const ALOFT_EVERY = 3;
/** The longest symbol, px (an arrow at full speed; a barb's staff is shorter): the terrain must clear it. */
const LONGEST_PX = 38;
/** Metres per CSS pixel at a latitude and zoom. */
const metresPerPx = (lat: number, zoom: number) => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);

/** Wind by altitude over a grid: east and north (m/s) per altitude and cell (row-major, like the grid). */
export type AloftField = {
  grid: GridGeometry;
  alts: number[];
  u: Float32Array[];
  v: Float32Array[];
  ground: (lat: number, lon: number) => number;
};

/** A symbol aloft, with the ground under it (m) and the ground wind at its column (what it lifts from). */
export type AloftSymbol = AloftArrow & { ground: number; ground10?: { fromDeg: number; speed: number } };

/** The ground wind arrows as drawn: the 3D columns stand on the same cells, so each ground arrow lifts into its own. */
export type GroundArrows = { grid: GridGeometry; dir: ArrayLike<number | null>; spd: ArrayLike<number | null> };

export type AloftView = {
  key: string;
  /** Symbols, thinned for the zoom, with the ground under each (m). */
  arrows: AloftSymbol[];
  /** The longest symbol, m on the ground at this zoom (what the terrain was checked to clear). */
  lengthM: number;
  field: AloftField;
};

type Ground = { at: (lat: number, lon: number) => number };

const ids = new WeakMap<object, number>();
let nextId = 0;
/** A number for an object, the same as long as it lives. */
const idOf = (o: object) => {
  let n = ids.get(o);
  if (n === undefined) ids.set(o, (n = ++nextId));
  return n;
};

/** The finest zoom (9 at most) at which a box needs at most 25 elevation tiles. */
export function groundZoom(b: BBox) {
  for (let z = 9; z > 5; z--) {
    const n = 2 ** z,
      tx = (lon: number) => Math.floor(((lon + 180) / 360) * n);
    const ty = (lat: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
    if ((tx(b.east) - tx(b.west) + 1) * (ty(b.south) - ty(b.north) + 1) <= 25) return z;
  }
  return 5;
}

/**
 * Ground heights under the view (with a margin, snapped to half degrees so small pans load nothing), at zoom 9
 * (~200 m), or coarser where the box needs more than the 25 elevation tiles the reader takes at once. The last loaded stays in use while the next loads; outside it the ground is
 * unknown (NaN), and no wind is drawn there.
 */
function useGround(view: BBox | undefined, on: boolean) {
  const snap = (x: number, up: boolean) => (up ? Math.ceil(x * 2) : Math.floor(x * 2)) / 2;
  const box =
    view && on
      ? {
          west: snap(view.west - 0.25, false),
          south: snap(view.south - 0.15, false),
          east: snap(view.east + 0.25, true),
          north: snap(view.north + 0.15, true),
        }
      : undefined;
  const z = box ? groundZoom(box) : 9;
  const key = box ? `${box.west},${box.south},${box.east},${box.north}` : '';
  const [ground, setGround] = useState<{ key: string; g: Ground }>();
  useEffect(() => {
    if (!key || ground?.key === key) return;
    const ac = new AbortController();
    elevationSampler(z, box!.west, box!.south, box!.east, box!.north, ac.signal)
      .then((g) => setGround({ key, g }))
      .catch(() => {});
    return () => ac.abort();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return on ? ground?.g : undefined;
}

/**
 * Every `stride`-th cell keeps a symbol, so symbols stay `gapPx` apart on screen at this zoom (a power of 2: zooming
 * out drops every other one). The ground arrows (map/windGl.ts) and the columns over them use it.
 */
export function windStride(grid: GridGeometry, zoom: number, gapPx = GROUND_GAP_PX) {
  const mpp = metresPerPx((grid.bbox.south + grid.bbox.north) / 2, zoom),
    cellM = cellSize(grid);
  let s = 1;
  while (s < 256 && (s * cellM) / mpp < gapPx) s *= 2;
  return s;
}

export function useAloft(
  grid: WeatherGrid | undefined,
  t: number,
  band: { lo: number; hi: number },
  view: BBox | undefined,
  zoom: number,
  on: boolean,
  groundArrows?: GroundArrows,
): AloftView | undefined {
  // The view, clipped to the grid (a tilted view's box reaches the horizon).
  const g = grid?.bbox;
  const clipped = view &&
    g && {
      west: Math.max(view.west, g.west),
      south: Math.max(view.south, g.south),
      east: Math.min(view.east, g.east),
      north: Math.min(view.north, g.north),
    };
  const ground = useGround(
    clipped && clipped.west < clipped.east && clipped.south < clipped.north ? clipped : undefined,
    on && !!grid?.aloft,
  );
  // Without ground arrows, columns as far apart as they would be over them.
  const stride = grid ? windStride(grid, zoom, GROUND_GAP_PX * ALOFT_EVERY) : 1;
  const columnStride = groundArrows ? windStride(groundArrows.grid, zoom) * ALOFT_EVERY : 1;
  // The terrain check needs the symbols' length in metres: at the whole zoom level below (a little longer), so it
  // isn't redone at every step of a zoom.
  const zoomStep = Math.floor(zoom);
  return useMemo(() => {
    if (!on || !grid?.aloft || !ground) return undefined;
    const at = (lat: number, lon: number) => ground.at(lat, lon); // NaN outside what is loaded: no wind drawn there
    const alts = ALOFT_ALTITUDES.filter((z) => z >= band.lo && z <= band.hi);
    const cells = grid.nx * grid.ny;
    const dLon = (grid.bbox.east - grid.bbox.west) / Math.max(1, grid.nx - 1),
      dLat = (grid.bbox.north - grid.bbox.south) / Math.max(1, grid.ny - 1);
    const cellOf = (a: AloftArrow) => [
      Math.round((a.lon - grid.bbox.west) / dLon),
      Math.round((a.lat - grid.bbox.south) / dLat),
    ];

    // The field: every cell at every altitude, underground included (it reads the 10 m wind there), so particles
    // move smoothly up to the slopes; the ground check stops them there.
    const u = alts.map(() => new Float32Array(cells).fill(NaN)),
      v = alts.map(() => new Float32Array(cells).fill(NaN));
    for (const a of windAloftAt(grid, t, alts, at, -1e9)) {
      const l = alts.indexOf(a.z),
        [i, j] = cellOf(a),
        r = (a.fromDeg * Math.PI) / 180;
      u[l][j * grid.nx + i] = -a.speed * Math.sin(r);
      v[l][j * grid.nx + i] = -a.speed * Math.cos(r);
    }

    // A profile per column: the altitudes stand over each other, each symbol starting from the column's line.
    // (Only altitudes with wind: up to 500 m over the top level.)
    const top = Math.max(...grid.aloft.height[grid.aloft.height.length - 1].filter(Number.isFinite)) + 500;
    const symAlts = symbolAltitudes(alts.filter((z) => z <= top));
    const lengthM = LONGEST_PX * metresPerPx((grid.bbox.south + grid.bbox.north) / 2, zoomStep);
    let arrows: AloftSymbol[];
    if (groundArrows) {
      // Over every ALOFT_EVERY-th drawn ground arrow each way, the wind aloft read there.
      const g = groundArrows.grid;
      arrows = [];
      for (let j = 0; j < g.ny; j += columnStride)
        for (let i = 0; i < g.nx; i += columnStride) {
          const { lat, lon } = gridCellCoord(g, i, j),
            ground0 = at(lat, lon);
          if (!Number.isFinite(ground0)) continue;
          const k = j * g.nx + i,
            d = groundArrows.dir[k],
            s = groundArrows.spd[k];
          const ground10 =
            d != null && s != null && Number.isFinite(d) && Number.isFinite(s) ? { fromDeg: d, speed: s } : undefined;
          for (const z of symAlts) {
            const l = alts.indexOf(z),
              we = sample(grid, u[l], lat, lon),
              wn = sample(grid, v[l], lat, lon);
            if (!Number.isFinite(we) || !Number.isFinite(wn)) continue;
            const a: AloftArrow = {
              lat,
              lon,
              z,
              speed: Math.hypot(we, wn),
              fromDeg: ((Math.atan2(-we, -wn) * 180) / Math.PI + 360) % 360,
            };
            if (clear(a, at, lengthM)) arrows.push({ ...a, ground: ground0, ground10 });
          }
        }
    } else {
      arrows = windAloftAt(grid, t, symAlts, at, ALOFT_CLEAR).flatMap((a) => {
        const [i, j] = cellOf(a);
        if (i % stride || j % stride) return [];
        return clear(a, at, lengthM) ? [{ ...a, ground: at(a.lat, a.lon) }] : [];
      });
    }
    return {
      // The grid and the ground are part of it: a new place, or its terrain coming in, redraws.
      key: `${grid.model.id}/${grid.times[0]}/${t}/${band.lo}-${band.hi}/${stride}/${zoomStep}/${idOf(grid)}/${idOf(ground)}/${groundArrows ? `${idOf(groundArrows.grid)}:${idOf(groundArrows.dir)}:${columnStride}` : ''}`,
      arrows,
      lengthM,
      field: { grid, alts, u, v, ground: at },
    };
  }, [grid, t, band.lo, band.hi, on, ground, stride, zoomStep, groundArrows, columnStride]);
}

/** A cell's size, m (the smaller side). */
function cellSize(g: GridGeometry) {
  const cos = Math.cos((((g.bbox.south + g.bbox.north) / 2) * Math.PI) / 180);
  return Math.min(
    ((g.bbox.east - g.bbox.west) / Math.max(1, g.nx - 1)) * M_PER_DEG * cos,
    ((g.bbox.north - g.bbox.south) / Math.max(1, g.ny - 1)) * M_PER_DEG,
  );
}

/** Bilinear over the cells that have a value (NaN where none of the four has). */
function sample(g: GridGeometry, f: ArrayLike<number>, lat: number, lon: number) {
  const x = ((lon - g.bbox.west) / (g.bbox.east - g.bbox.west)) * (g.nx - 1),
    y = ((lat - g.bbox.south) / (g.bbox.north - g.bbox.south)) * (g.ny - 1);
  if (!(x >= 0 && y >= 0 && x <= g.nx - 1 && y <= g.ny - 1)) return NaN;
  const i = Math.min(Math.floor(x), g.nx - 2),
    j = Math.min(Math.floor(y), g.ny - 2),
    fx = x - Math.max(0, i),
    fy = y - Math.max(0, j);
  let sum = 0,
    w = 0;
  for (const [di, dj, wt] of [
    [0, 0, (1 - fx) * (1 - fy)],
    [1, 0, fx * (1 - fy)],
    [0, 1, (1 - fx) * fy],
    [1, 1, fx * fy],
  ] as const) {
    const ii = Math.max(0, i) + di,
      jj = Math.max(0, j) + dj;
    if (ii >= g.nx || jj >= g.ny) continue;
    const val = f[jj * g.nx + ii];
    if (Number.isFinite(val) && wt > 0) (sum += val * wt), (w += wt);
  }
  return w > 0 ? sum / w : NaN;
}

/**
 * The terrain stays CLEAR m below the symbol along its length: arrows reach downwind from the column, barbs upwind
 * (the longest either is drawn: see WindAloftLayer).
 */
function clear(a: AloftArrow, at: (lat: number, lon: number) => number, lengthM: number) {
  const to = ((a.fromDeg + 180) * Math.PI) / 180,
    cosLat = Math.cos((a.lat * Math.PI) / 180);
  for (const f of [-1, -0.5, 0, 0.5, 1]) {
    const lat = a.lat + (Math.cos(to) * f * lengthM) / M_PER_DEG,
      lon = a.lon + (Math.sin(to) * f * lengthM) / (M_PER_DEG * cosLat);
    if (!(at(lat, lon) + ALOFT_CLEAR <= a.z)) return false; // unknown ground counts as too close
  }
  return true;
}
