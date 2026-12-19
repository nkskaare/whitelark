// A local wind model: a box of air over terrain, turned to face the wind, and a wind field in it that flows around
// and over the terrain without piling up anywhere (mass-consistent, like WindNinja's: no turbulence, no momentum).
//
// The box: the inflow wind comes from a profile by altitude (the forecast's wind at heights and pressure levels),
// slowed near the ground (log profile). The upwind face takes it as given; the ground and the lid let nothing through;
// the sides and the back let air leave (or enter) freely. The terrain is a staircase of solid cells. Starting from the
// inflow wind everywhere, the field is corrected by the gradient of a potential φ so that every cell's inflow equals
// its outflow: ∇·(u0 − K∇φ) = 0, a Poisson equation for φ, solved by red-black SOR from coarse to fine grids. K weighs
// vertical against horizontal correction: 1 neutral air (flows over), lower in stable air (it would rather go around).
//
// Grids: cells (i along the box's wind, j across it to the left, k up), the same size h in all three directions.
// Faces between cells carry the velocities (a staggered grid). Pure TypeScript: runs in Node (the wind service) or
// a browser.

/** Wind by altitude: heights (m above sea level, rising) with the wind's east and north components (m/s). */
export type Inflow = { z: number[]; east: number[]; north: number[] };

export type WindBox = {
  lat: number;
  lon: number;
  /** Side of the square box (m). */
  sizeM: number;
  /** Where the box's wind comes from (° clockwise from north): it faces this way. */
  fromDeg: number;
  inflow: Inflow;
  /** Ease of vertical motion: 1 neutral air, ~0.15 stable air. */
  vertical: number;
};

export type WindDomain = {
  nx: number;
  ny: number;
  nz: number;
  /** Cell size (m). */
  h: number;
  /** Height of the box floor and lid (m above sea level). */
  floor: number;
  lid: number;
  /** Solid cells at the bottom of each column (index j * nx + i). */
  ground: Uint16Array;
  /** Terrain height per column (m). */
  terrain: Float32Array;
  /** Inflow along (a) and across (c) the box per level k, before slowing near the ground. */
  along: Float32Array;
  across: Float32Array;
  /** Divergence of the first-guess wind per cell (index (k * ny + j) * nx + i), 0 in solid cells. */
  div0: Float32Array;
  vertical: number;
};

const Z0 = 0.03; // roughness length of snow-covered terrain (m)
const ZREF = 100; // above this height over the ground the inflow wind is as the profile says
const M_PER_DEG = 111320;

/** How much of the free wind is left at a height above the ground (log profile, 1 from ZREF up). */
export const nearGround = (agl: number) =>
  Math.min(1, Math.max(0, Math.log(Math.max(agl, Z0 * 1.01) / Z0) / Math.log(ZREF / Z0)));

/** The inflow at an altitude: linear between levels, constant beyond them. */
export function inflowAt(f: Inflow, z: number): [number, number] {
  const n = f.z.length;
  if (n === 0) return [0, 0];
  if (z <= f.z[0]) return [f.east[0], f.north[0]];
  if (z >= f.z[n - 1]) return [f.east[n - 1], f.north[n - 1]];
  let k = 1;
  while (f.z[k] < z) k++;
  const t = (z - f.z[k - 1]) / (f.z[k] - f.z[k - 1]);
  return [f.east[k - 1] + (f.east[k] - f.east[k - 1]) * t, f.north[k - 1] + (f.north[k] - f.north[k - 1]) * t];
}

/** Where the wind comes from, on average, between two altitudes (° from north), and its mean speed. */
export function meanWind(f: Inflow, from: number, to: number) {
  let e = 0,
    n = 0,
    s = 0,
    c = 0;
  for (let z = from; z <= to; z += 50) {
    const [we, wn] = inflowAt(f, z);
    e += we;
    n += wn;
    s += Math.hypot(we, wn);
    c++;
  }
  return { fromDeg: ((Math.atan2(-e, -n) * 180) / Math.PI + 360) % 360, speed: s / Math.max(1, c) };
}

/** A uniform wind from one direction, at `speed10` 10 m above the ground (for wind set by hand). */
export function uniformInflow(fromDeg: number, speed10: number): Inflow {
  const s = speed10 / nearGround(10),
    b = (fromDeg * Math.PI) / 180;
  return { z: [0], east: [-s * Math.sin(b)], north: [-s * Math.cos(b)] };
}

/** Unit vectors of the box in metres east/north: f along the wind (where it blows to), l across it to the left. */
export function boxAxes(fromDeg: number) {
  const b = ((fromDeg + 180) * Math.PI) / 180;
  return { f: [Math.sin(b), Math.cos(b)] as const, l: [-Math.cos(b), Math.sin(b)] as const };
}

/** Lat/lon of a point in the box given in metres along (x) and across (y) the wind from its centre. */
export function boxPoint(box: Pick<WindBox, 'lat' | 'lon' | 'fromDeg'>, x: number, y: number) {
  const { f, l } = boxAxes(box.fromDeg);
  const e = x * f[0] + y * l[0],
    n = x * f[1] + y * l[1];
  return { lat: box.lat + n / M_PER_DEG, lon: box.lon + e / (M_PER_DEG * Math.cos((box.lat * Math.PI) / 180)) };
}

/** The box's corners, upwind-left first, going round: [lon, lat][]. */
export function boxCorners(box: Pick<WindBox, 'lat' | 'lon' | 'fromDeg' | 'sizeM'>): [number, number][] {
  const s = box.sizeM / 2;
  return [
    [-s, s],
    [s, s],
    [s, -s],
    [-s, -s],
  ].map(([x, y]) => {
    const p = boxPoint(box, x, y);
    return [p.lon, p.lat];
  });
}

/**
 * The grid for a box at n cells along each side (a multiple of 4), from terrain heights. The lid is high enough
 * above the highest terrain that the air up there is undisturbed. Coarser grids of the same box pass the finest's
 * floor and lid.
 */
export function windDomain(
  box: WindBox,
  n: number,
  elevAt: (lat: number, lon: number) => number,
  lidOf?: { floor: number; lid: number },
): WindDomain {
  const nx = n,
    ny = n,
    h = box.sizeM / n;
  const terrain = new Float32Array(nx * ny);
  let lo = Infinity,
    hi = -Infinity;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const p = boxPoint(box, -box.sizeM / 2 + (i + 0.5) * h, -box.sizeM / 2 + (j + 0.5) * h);
      let e = elevAt(p.lat, p.lon);
      if (!Number.isFinite(e)) e = 0;
      terrain[j * nx + i] = e;
      lo = Math.min(lo, e);
      hi = Math.max(hi, e);
    }
  const floor = lidOf?.floor ?? Math.floor(lo - h);
  const lid0 = lidOf?.lid ?? hi + Math.max(1500, 0.6 * (hi - lo));
  const nz = Math.max(8, Math.ceil((lid0 - floor) / h / 4) * 4);
  const ground = new Uint16Array(nx * ny);
  for (let c = 0; c < nx * ny; c++) ground[c] = Math.min(nz - 2, Math.max(1, Math.round((terrain[c] - floor) / h)));
  const { f, l } = boxAxes(box.fromDeg);
  const along = new Float32Array(nz),
    across = new Float32Array(nz);
  for (let k = 0; k < nz; k++) {
    const [e, nn] = inflowAt(box.inflow, floor + (k + 0.5) * h);
    along[k] = e * f[0] + nn * f[1];
    across[k] = e * l[0] + nn * l[1];
  }
  const d: WindDomain = {
    nx,
    ny,
    nz,
    h,
    floor,
    lid: floor + nz * h,
    ground,
    terrain,
    along,
    across,
    div0: new Float32Array(nx * ny * nz),
    vertical: box.vertical,
  };
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        if (k < ground[j * nx + i]) continue;
        d.div0[(k * ny + j) * nx + i] =
          (u0Face(d, i + 1, j, k) - u0Face(d, i, j, k) + v0Face(d, i, j + 1, k) - v0Face(d, i, j, k)) / h;
      }
  return d;
}

/** First-guess wind along the box through the x-face at i (between cells i−1 and i): 0 where either side is solid. */
export function u0Face(d: WindDomain, i: number, j: number, k: number) {
  const c = j * d.nx;
  const g = Math.max(d.ground[c + Math.max(0, i - 1)], d.ground[c + Math.min(d.nx - 1, i)]);
  return k < g ? 0 : d.along[k] * nearGround((k - g + 0.5) * d.h);
}

/** First-guess wind across the box through the y-face at j (between cells j−1 and j). */
export function v0Face(d: WindDomain, i: number, j: number, k: number) {
  const g = Math.max(d.ground[Math.max(0, j - 1) * d.nx + i], d.ground[Math.min(d.ny - 1, j) * d.nx + i]);
  return k < g ? 0 : d.across[k] * nearGround((k - g + 0.5) * d.h);
}

/**
 * Red-black SOR sweeps for φ. A cell's neighbours: fluid ones count; past the sides and the back φ = 0 (free
 * outflow), counting with weight but adding nothing; the inflow face, the lid and solids don't count.
 */
export function solveWind(d: WindDomain, iterations: number, phi = new Float32Array(d.nx * d.ny * d.nz), omega = 1.9) {
  const { nx, ny, nz, ground, div0 } = d,
    h2 = d.h * d.h,
    kv = d.vertical,
    layer = nx * ny;
  for (let it = 0; it < iterations; it++)
    for (let colour = 0; colour < 2; colour++)
      for (let k = 0; k < nz; k++)
        for (let j = 0; j < ny; j++) {
          const row = j * nx;
          for (let i = (j + k + colour) & 1; i < nx; i += 2) {
            const col = row + i,
              g = ground[col];
            if (k < g) continue;
            const c = k * layer + col;
            let sum = 0,
              w = 0;
            if (i > 0) {
              if (k >= ground[col - 1]) {
                sum += phi[c - 1];
                w++;
              }
            }
            if (i < nx - 1) {
              if (k >= ground[col + 1]) {
                sum += phi[c + 1];
                w++;
              }
            } else w++;
            if (j > 0) {
              if (k >= ground[col - nx]) {
                sum += phi[c - nx];
                w++;
              }
            } else w++;
            if (j < ny - 1) {
              if (k >= ground[col + nx]) {
                sum += phi[c + nx];
                w++;
              }
            } else w++;
            if (k < nz - 1) {
              sum += kv * phi[c + layer];
              w += kv;
            }
            if (k - 1 >= g) {
              sum += kv * phi[c - layer];
              w += kv;
            }
            if (w === 0) continue;
            phi[c] += omega * ((sum - h2 * div0[c]) / w - phi[c]);
          }
        }
  return phi;
}

/** A coarse grid's φ as the first guess for a grid twice as fine (same box, floor and lid). */
export function prolong(coarse: WindDomain, phi: Float32Array, fine: WindDomain) {
  const out = new Float32Array(fine.nx * fine.ny * fine.nz);
  for (let k = 0; k < fine.nz; k++)
    for (let j = 0; j < fine.ny; j++)
      for (let i = 0; i < fine.nx; i++)
        out[(k * fine.ny + j) * fine.nx + i] =
          phi[(Math.min(coarse.nz - 1, k >> 1) * coarse.ny + (j >> 1)) * coarse.nx + (i >> 1)];
  return out;
}

/** Velocity through each face after the correction: u = u0 − ∂φ/∂x, v = v0 − ∂φ/∂y, w = −K ∂φ/∂z (0 through solids). */
export function faceVelocity(d: WindDomain, phi: Float32Array) {
  const { nx, ny, nz, h } = d;
  const fluid = (i: number, j: number, k: number) =>
    i >= 0 && j >= 0 && i < nx && j < ny && k >= d.ground[j * nx + i] && k < nz;
  const at = (i: number, j: number, k: number) =>
    i < 0 || j < 0 || i >= nx || j >= ny ? 0 : phi[(k * ny + j) * nx + i];
  return {
    /** Through the x-face at i (between i−1 and i). The inflow face (i = 0) is as given. */
    u(i: number, j: number, k: number) {
      if (i === 0) return fluid(0, j, k) ? u0Face(d, 0, j, k) : 0;
      const a = fluid(i - 1, j, k),
        b = i === nx || fluid(i, j, k);
      return a && b ? u0Face(d, i, j, k) - (at(i, j, k) - at(i - 1, j, k)) / h : 0;
    },
    /** Through the y-face at j (between j−1 and j); past the sides φ = 0. */
    v(i: number, j: number, k: number) {
      const a = j === 0 || fluid(i, j - 1, k),
        b = j === ny || fluid(i, j, k);
      return a && b ? v0Face(d, i, j, k) - (at(i, j, k) - at(i, j - 1, k)) / h : 0;
    },
    /** Through the z-face at k (between k−1 and k). */
    w(i: number, j: number, k: number) {
      if (k <= d.ground[j * nx + i] || k >= nz) return 0;
      return (-d.vertical * (at(i, j, k) - at(i, j, k - 1))) / h;
    },
  };
}

export type WindSurface = {
  nx: number;
  ny: number;
  /** Along (u) and across-to-the-left (v) the box, and vertical (w), in the first cell above the ground (m/s). */
  u: Float32Array;
  v: Float32Array;
  w: Float32Array;
  speed: Float32Array;
  /** Speed against the inflow at the same height above ground over flat ground: > 1 speeds up, < 1 slows. */
  ratio: Float32Array;
  /** Height above ground of these values (m). */
  agl: number;
  /** Largest leftover imbalance (inflow − outflow) of a cell, against the inflow's speed aloft: ~0 when solved. */
  residual: number;
};

const openMean = (a: number, b: number, aShut: boolean, bShut: boolean) =>
  aShut ? (bShut ? 0 : b) : bShut ? a : (a + b) / 2;

/** The wind just above the ground, from the solved φ. */
export function windSurface(d: WindDomain, phi: Float32Array): WindSurface {
  const { nx, ny, nz, h } = d,
    n = nx * ny;
  const fv = faceVelocity(d, phi);
  const u = new Float32Array(n),
    v = new Float32Array(n),
    w = new Float32Array(n),
    speed = new Float32Array(n),
    ratio = new Float32Array(n);
  const ng = nearGround(h / 2);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i,
        k = d.ground[c];
      // Average the cell's open faces only: a face closed by a neighbour's higher ground is wall, not calm air.
      u[c] = openMean(
        fv.u(i, j, k),
        fv.u(i + 1, j, k),
        i > 0 && k < d.ground[c - 1],
        i < nx - 1 && k < d.ground[c + 1],
      );
      v[c] = openMean(
        fv.v(i, j, k),
        fv.v(i, j + 1, k),
        j > 0 && k < d.ground[c - nx],
        j < ny - 1 && k < d.ground[c + nx],
      );
      w[c] = (fv.w(i, j, k) + fv.w(i, j, k + 1)) / 2;
      speed[c] = Math.hypot(u[c], v[c]);
      const free = Math.hypot(d.along[k], d.across[k]) * ng;
      ratio[c] = free > 0.05 ? speed[c] / free : 1;
    }
  let residual = 0;
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        if (k < d.ground[j * nx + i]) continue;
        const div =
          fv.u(i + 1, j, k) - fv.u(i, j, k) + fv.v(i, j + 1, k) - fv.v(i, j, k) + fv.w(i, j, k + 1) - fv.w(i, j, k);
        residual = Math.max(residual, Math.abs(div));
      }
  const scale = Math.max(0.1, Math.hypot(d.along[nz - 1], d.across[nz - 1]));
  return { nx, ny, u, v, w, speed, ratio, agl: h / 2, residual: residual / scale };
}

/** Grid sizes from coarse to fine for a finest size n (each half the next), down to about 16 cells. */
export function windLevels(n: number) {
  const out = [n];
  while (out[0] / 2 >= 16 && out[0] % 8 === 0) out.unshift(out[0] / 2);
  return out;
}

/** Sweeps per level, finest last: the coarse levels do the long-range work cheaply. */
export const levelSweeps = (levels: number) =>
  Array.from({ length: levels }, (_, i) => (i === levels - 1 ? 120 : i === levels - 2 ? 200 : 400));

/** Solve a box from coarse to fine: the finest grid has n cells a side. */
export function solveBox(box: WindBox, n: number, elevAt: (lat: number, lon: number) => number) {
  const finest = windDomain(box, n, elevAt);
  const levels = windLevels(n),
    its = levelSweeps(levels.length);
  let prev: { d: WindDomain; phi: Float32Array } | undefined;
  for (let li = 0; li < levels.length; li++) {
    const d =
      li === levels.length - 1 ? finest : windDomain(box, levels[li], elevAt, { floor: finest.floor, lid: finest.lid });
    prev = { d, phi: solveWind(d, its[li], prev ? prolong(prev.d, prev.phi, d) : undefined) };
  }
  return { domain: finest, phi: prev!.phi, surface: windSurface(finest, prev!.phi) };
}

/**
 * Streamlines over the surface wind, spaced evenly: seeds on a grid, each line traced both ways in half-cell steps,
 * stopping where it runs into another line's space, calm air or the edge. Paths as [lon, lat], upwind first, with
 * their mean speed.
 */
export function streamlines(
  box: Pick<WindBox, 'lat' | 'lon' | 'fromDeg' | 'sizeM'>,
  s: Pick<WindSurface, 'nx' | 'ny' | 'u' | 'v' | 'speed'>,
) {
  const { nx, ny, u, v, speed } = s;
  const gap = Math.max(3, Math.round(nx / 22)),
    ow = Math.ceil(nx / gap);
  const occ = new Int32Array(ow * Math.ceil(ny / gap)).fill(-1);
  const sample = (f: ArrayLike<number>, x: number, y: number) => {
    const fx = Math.min(nx - 1.001, Math.max(0, x - 0.5)),
      fy = Math.min(ny - 1.001, Math.max(0, y - 0.5));
    const i = Math.floor(fx),
      j = Math.floor(fy),
      a = fx - i,
      b = fy - j,
      c = j * nx + i;
    return (f[c] * (1 - a) + f[c + 1] * a) * (1 - b) + (f[c + nx] * (1 - a) + f[c + nx + 1] * a) * b;
  };
  const lines: { path: [number, number][]; speed: number }[] = [];
  const trace = (x: number, y: number, dir: 1 | -1, id: number) => {
    const pts: [number, number][] = [];
    for (let step = 0; step < 6 * nx; step++) {
      if (x < 0 || y < 0 || x > nx || y > ny) break;
      const cell = Math.floor(y / gap) * ow + Math.floor(x / gap);
      if (occ[cell] >= 0 && occ[cell] !== id) break;
      occ[cell] = id;
      pts.push([x, y]);
      const u1 = sample(u, x, y),
        v1 = sample(v, x, y),
        s1 = Math.hypot(u1, v1);
      if (s1 < 0.2) break;
      const xm = x + (dir * 0.25 * u1) / s1,
        ym = y + (dir * 0.25 * v1) / s1;
      const u2 = sample(u, xm, ym),
        v2 = sample(v, xm, ym),
        s2 = Math.hypot(u2, v2) || 1;
      x += (dir * 0.5 * u2) / s2;
      y += (dir * 0.5 * v2) / s2;
    }
    return pts;
  };
  for (let gy = 0; gy < ny; gy += gap)
    for (let gx = 0; gx < nx; gx += gap) {
      const x = gx + gap / 2,
        y = gy + gap / 2;
      if (occ[Math.floor(y / gap) * ow + Math.floor(x / gap)] >= 0) continue;
      const id = lines.length;
      const cells = [...trace(x, y, -1, id).reverse(), ...trace(x, y, 1, id).slice(1)];
      if (cells.length < 8) continue;
      let sum = 0;
      for (const [cx, cy] of cells) sum += sample(speed, cx, cy);
      lines.push({
        path: cells.map(([cx, cy]) => {
          const p = boxPoint(box, -box.sizeM / 2 + (cx / nx) * box.sizeM, -box.sizeM / 2 + (cy / ny) * box.sizeM);
          return [+p.lon.toFixed(6), +p.lat.toFixed(6)];
        }),
        speed: +(sum / cells.length).toFixed(1),
      });
    }
  return lines;
}
