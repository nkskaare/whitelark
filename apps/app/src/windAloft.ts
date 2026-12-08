// Wind aloft for the 3D wind view, drawn the way the wind direction setting says (arrows, barbs or particles):
// - symbols (arrows, barbs) at fixed altitudes over the grid cells, inside the chosen altitude band, thinned out as
//   the map zooms out, and kept only if the terrain under their whole length (tail, middle, tip) is at least CLEAR
//   metres below them;
// - the field particles drift in: the wind per altitude and cell, and the ground, so a particle that comes within
//   CLEAR of the terrain starts again elsewhere.
import { useEffect, useMemo, useState } from 'react';
import { windAloftAt, type AloftArrow, type GridGeometry, type WeatherGrid } from '@snowy/core';
import { elevationSampler } from './map/analysisProtocol';

/** Altitudes drawn (m above sea level). */
export const ALOFT_ALTITUDES = [1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000];
/** Symbol length at full speed (m on the ground) when every cell has one; thinned out, symbols grow with the gap. */
export const ALOFT_LENGTH_M = 3000;
/** How far above the terrain wind is drawn (m). */
export const ALOFT_CLEAR = 150;
const M_PER_DEG = 111320;
/** Symbols at least this far apart on screen (px): every 2nd, 4th… cell when zoomed out. */
const MIN_GAP_PX = 110;

/** Wind by altitude over a grid: east and north (m/s) per altitude and cell (row-major, like the grid). */
export type AloftField = {
  grid: GridGeometry;
  alts: number[];
  u: Float32Array[];
  v: Float32Array[];
  ground: (lat: number, lon: number) => number;
};

export type AloftView = {
  key: string;
  /** Symbols, thinned for the zoom. */
  arrows: AloftArrow[];
  lengthM: number;
  field: AloftField;
};

type Ground = { at: (lat: number, lon: number) => number };

/** Ground heights over the grid's box (zoom 9, ~200 m), loaded once per box. */
function useGround(grid: WeatherGrid | undefined, on: boolean) {
  const b = grid?.bbox;
  const key = b && on ? `${b.west},${b.south},${b.east},${b.north}` : '';
  const [ground, setGround] = useState<{ key: string; g: Ground }>();
  useEffect(() => {
    if (!key || ground?.key === key) return;
    const ac = new AbortController();
    const pad = 0.1;
    elevationSampler(9, b!.west - pad, b!.south - pad, b!.east + pad, b!.north + pad, ac.signal)
      .then((g) => setGround({ key, g }))
      .catch(() => {});
    return () => ac.abort();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return ground?.key === key ? ground.g : undefined;
}

/** Every `stride`-th cell keeps a symbol, so symbols stay MIN_GAP_PX apart at this zoom (a power of 2: zooming out drops every other one). */
export function aloftStride(grid: GridGeometry, zoom: number) {
  const lat = (grid.bbox.south + grid.bbox.north) / 2, cos = Math.cos((lat * Math.PI) / 180);
  const cellM = Math.min(((grid.bbox.east - grid.bbox.west) / Math.max(1, grid.nx - 1)) * M_PER_DEG * cos,
    ((grid.bbox.north - grid.bbox.south) / Math.max(1, grid.ny - 1)) * M_PER_DEG);
  const mpp = (40075016.686 * cos) / (512 * 2 ** zoom);
  let s = 1;
  while (s < 16 && (s * cellM) / mpp < MIN_GAP_PX) s *= 2;
  return s;
}

export function useAloft(grid: WeatherGrid | undefined, t: number, band: { lo: number; hi: number }, zoom: number, on: boolean): AloftView | undefined {
  const ground = useGround(grid, on && !!grid?.aloft);
  const stride = grid ? aloftStride(grid, zoom) : 1;
  return useMemo(() => {
    if (!on || !grid?.aloft || !ground) return undefined;
    const at = (lat: number, lon: number) => {
      const e = ground.at(lat, lon);
      return Number.isNaN(e) ? 0 : e;
    };
    const alts = ALOFT_ALTITUDES.filter((z) => z >= band.lo && z <= band.hi);
    const cells = grid.nx * grid.ny;
    const dLon = (grid.bbox.east - grid.bbox.west) / Math.max(1, grid.nx - 1), dLat = (grid.bbox.north - grid.bbox.south) / Math.max(1, grid.ny - 1);
    const cellOf = (a: AloftArrow) => [Math.round((a.lon - grid.bbox.west) / dLon), Math.round((a.lat - grid.bbox.south) / dLat)];

    // The field: every cell at every altitude, underground included (it reads the 10 m wind there), so particles
    // move smoothly up to the slopes; the ground check stops them there.
    const u = alts.map(() => new Float32Array(cells).fill(NaN)), v = alts.map(() => new Float32Array(cells).fill(NaN));
    for (const a of windAloftAt(grid, t, alts, at, -1e9)) {
      const l = alts.indexOf(a.z), [i, j] = cellOf(a), r = (a.fromDeg * Math.PI) / 180;
      u[l][j * grid.nx + i] = -a.speed * Math.sin(r);
      v[l][j * grid.nx + i] = -a.speed * Math.cos(r);
    }

    const lengthM = ALOFT_LENGTH_M * Math.min(stride, 4);
    const arrows = windAloftAt(grid, t, alts, at, ALOFT_CLEAR).filter((a) => {
      const [i, j] = cellOf(a);
      return i % stride === 0 && j % stride === 0 && clear(a, at, lengthM);
    });
    return {
      key: `${grid.model.id}/${grid.times[0]}/${t}/${band.lo}-${band.hi}/${stride}`,
      arrows, lengthM,
      field: { grid, alts, u, v, ground: at },
    };
  }, [grid, t, band.lo, band.hi, on, ground, stride]);
}

/** The terrain stays CLEAR m below the symbol at its ends and middle (the longest it is drawn: see WindAloftLayer). */
function clear(a: AloftArrow, at: (lat: number, lon: number) => number, lengthM: number) {
  const to = ((a.fromDeg + 180) * Math.PI) / 180, cosLat = Math.cos((a.lat * Math.PI) / 180);
  for (const f of [-1, -0.5, 0, 0.5]) {
    const lat = a.lat + (Math.cos(to) * f * lengthM) / M_PER_DEG, lon = a.lon + (Math.sin(to) * f * lengthM) / (M_PER_DEG * cosLat);
    if (at(lat, lon) + ALOFT_CLEAR > a.z) return false;
  }
  return true;
}
