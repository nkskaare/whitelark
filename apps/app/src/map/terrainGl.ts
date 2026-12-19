// The terrain overlays drawn by the graphics card (docs/PLAN-performance.md, step 4b). One WebGL2 context on a 256 ×
// 256 OffscreenCanvas, in the tile worker: the elevation tiles go up once into a texture array and stay there, and
// each tile is one draw of a fragment shader that works out slope and aspect per pixel (Horn's method, as
// core/terrain.ts) and colours it for its overlay. The pixels are read back in the worker (256 KB, cheap there) and
// leave as an ordinary ImageBitmap. One taken straight from the GL canvas (transferToImageBitmap) stalled the main
// thread when MapLibre uploaded it (time drag with the danger layer: about 540 ms blocked in the iOS simulator, against
// about 150 with the read-back), and its straight colours came out as if premultiplied (too bright).
//
// The rules (scales, filter rules, forecast problems, sun bands) come in as numbers: terrainTiles.ts prepares them
// and keeps the CPU version of each overlay as the reference to check against (whitelarkTiles.compareTile).
import { ASPECTS, FILTER_FLAT_DEG, hexToRgba, SUN_BANDS, type GridGeometry, type Scale } from '@whitelark/core';

const SIZE = 256;
/** Elevation tiles kept on the graphics card: 96 × 256 KB = 24 MB. A sun tile needs its own and up to 25 around it. */
const LAYERS = 96;
const MAX_STOPS = 16;
const MISSING = -1e30;
export const MAX_FORECASTS = 16,
  MAX_PROBLEMS = 48;

const VERT = `#version 300 es
void main() {
  // One triangle over the whole canvas.
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const n1 = (v: number) => v.toFixed(6);

const COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
uniform sampler2DArray dem;
uniform int tile;      // this tile's layer in dem
uniform float pixM;    // metres per pixel
out vec4 color;

const float NONE = -1e29;
bool miss(float v) { return v < NONE; }

// The CPU's pixel: x to the east, y down from the top. Row 0 of the framebuffer is the tile's top row, so readPixels
// gives the rows in ImageData order.
ivec2 pix() { return ivec2(int(gl_FragCoord.x), int(gl_FragCoord.y)); }

// The tile's own elevation, clamped at its edges (as analyseTerrain).
float el(int x, int y) { return texelFetch(dem, ivec3(clamp(x, 0, ${SIZE - 1}), clamp(y, 0, ${SIZE - 1}), tile), 0).r; }

// Slope and aspect in degrees (Horn's method, as core's analyseTerrain). Aspect: 0 = north, clockwise.
vec2 slopeAspect(ivec2 p) {
  int x = p.x, y = p.y;
  float a = el(x - 1, y - 1), b = el(x, y - 1), c = el(x + 1, y - 1);
  float d = el(x - 1, y), f = el(x + 1, y);
  float g = el(x - 1, y + 1), h = el(x, y + 1), i = el(x + 1, y + 1);
  float dzdx = (c + 2.0 * f + i - (a + 2.0 * d + g)) / (8.0 * pixM);
  float dzdy = (g + 2.0 * h + i - (a + 2.0 * b + c)) / (8.0 * pixM);
  float slope = degrees(atan(length(vec2(dzdx, dzdy))));
  // atan2(0, −0) is 180° on the CPU; GLSL leaves atan(0, 0) undefined.
  float deg = (dzdx == 0.0 && dzdy == 0.0) ? 180.0 : degrees(atan(dzdx, -dzdy));
  return vec2(slope, mod(deg + 540.0, 360.0));
}

// As core's aspectSector: 0 = N, 1 = NE … 7 = NW.
int sector(float aspect) { return int(floor(aspect / 45.0 + 0.5)) % 8; }

// As core's scaleColor (0–255 per channel, rounded the same way).
vec4 scaleColor(float v, float sv[${MAX_STOPS}], vec4 sc[${MAX_STOPS}], int cnt, bool classes) {
  if (miss(v) || cnt == 0) return vec4(0.0);
  if (classes) {
    vec4 c = vec4(0.0);
    for (int k = 0; k < ${MAX_STOPS}; k++) { if (k >= cnt) break; if (v >= sv[k]) c = sc[k]; }
    return c;
  }
  if (v <= sv[0]) return sc[0];
  for (int k = 1; k < ${MAX_STOPS}; k++) {
    if (k >= cnt) break;
    if (v <= sv[k]) {
      float t = (v - sv[k - 1]) / (sv[k] - sv[k - 1]);
      return floor(sc[k - 1] + (sc[k] - sc[k - 1]) * t + 0.5);
    }
  }
  return sc[cnt - 1];
}
`;

const SCALE = (s: string) =>
  `uniform float sv${s}[${MAX_STOPS}]; uniform vec4 sc${s}[${MAX_STOPS}]; uniform int cnt${s}; uniform bool cls${s};\n`;
const color = (s: string, v: string) => `scaleColor(${v}, sv${s}, sc${s}, cnt${s}, cls${s})`;

/** Grid sampling as core's sampleField / sampleFieldCubic, over grid textures (32-bit floats, missing = −1e30). */
const GRID = `
uniform ivec2 n;     // nx, ny
uniform vec4 box;    // west, east, south, north
uniform vec2 merc;   // the tile's Mercator y at its north and south edge
uniform vec2 lonX;   // the tile's west and east longitude

float q(sampler2D t, int x, int y) { return texelFetch(t, ivec2(x, y), 0).r; }

float bilinear(sampler2D t, float fx, float fy) {
  int x0 = int(floor(fx)), y0 = int(floor(fy));
  int x1 = min(x0 + 1, n.x - 1), y1 = min(y0 + 1, n.y - 1);
  float tx = fx - float(x0), ty = fy - float(y0);
  float a = q(t, x0, y0), b = q(t, x1, y0), c = q(t, x0, y1), d = q(t, x1, y1);
  if (miss(a) || miss(b) || miss(c) || miss(d)) return -1e30;
  return a * (1.0 - tx) * (1.0 - ty) + b * tx * (1.0 - ty) + c * (1.0 - tx) * ty + d * tx * ty;
}

vec4 cubicW(float t) {
  float t2 = t * t, t3 = t2 * t;
  return vec4(-t3 + 2.0 * t2 - t, 3.0 * t3 - 5.0 * t2 + 2.0, -3.0 * t3 + 4.0 * t2 + t, t3 - t2) / 2.0;
}

float cubic(sampler2D t, float fx, float fy) {
  int x0 = min(int(floor(fx)), n.x - 2), y0 = min(int(floor(fy)), n.y - 2);
  if (x0 < 0 || y0 < 0) return bilinear(t, fx, fy);
  vec4 wx = cubicW(fx - float(x0)), wy = cubicW(fy - float(y0));
  float sum = 0.0;
  for (int r = 0; r < 4; r++) {
    int y = clamp(y0 - 1 + r, 0, n.y - 1);
    float row = 0.0;
    for (int c = 0; c < 4; c++) {
      float v = q(t, clamp(x0 - 1 + c, 0, n.x - 1), y);
      if (miss(v)) return bilinear(t, fx, fy);
      row += v * wx[c];
    }
    sum += row * wy[r];
  }
  return sum;
}

// The grid position of a pixel's centre; false outside the grid.
bool gridPos(ivec2 p, out vec2 f) {
  float y = merc.x - ((float(p.y) + 0.5) / ${SIZE}.0) * (merc.x - merc.y);
  float lat = 114.59155902616465 * atan(exp(y)) - 90.0;
  float lon = lonX.x + ((float(p.x) + 0.5) / ${SIZE}.0) * (lonX.y - lonX.x);
  f = vec2(((lon - box.x) / (box.y - box.x)) * float(n.x - 1), ((lat - box.z) / (box.w - box.z)) * float(n.y - 1));
  return !(f.x < 0.0 || f.y < 0.0 || f.x > float(n.x - 1) || f.y > float(n.y - 1));
}
`;

const FRAG: Record<string, () => string> = {
  slope: () => `${COMMON}${SCALE('0')}
void main() { color = ${color('0', 'slopeAspect(pix()).x')} / 255.0; }`,

  aspect: () => `${COMMON}${SCALE('0')}
void main() {
  vec2 sa = slopeAspect(pix());
  color = sa.x >= 10.0 ? ${color('0', 'sa.y')} / 255.0 : vec4(0.0);
}`,

  // The terrain filter: up to 4 rules (slope from–to, height from–to, aspects as bits from N clockwise, 0 = any).
  filter: () => `${COMMON}
uniform int nRules;
uniform vec4 rule[4];     // slope lo, slope hi, min height, max height
uniform int ruleMask[4];
uniform bool ruleOn[4];
uniform vec4 ruleColor[4]; // 0–255
uniform bool mixed;
bool matches(int i, vec2 sa, float elev) {
  vec4 r = rule[i];
  if (sa.x < r.x || sa.x > r.y || elev < r.z || elev > r.w) return false;
  if (ruleMask[i] != 0) {
    if (sa.x < ${n1(FILTER_FLAT_DEG)}) return false;
    if (((ruleMask[i] >> sector(sa.y)) & 1) == 0) return false;
  }
  return true;
}
void main() {
  ivec2 p = pix();
  vec2 sa = slopeAspect(p);
  float elev = el(p.x, p.y);
  color = vec4(0.0);
  if (!mixed) {
    for (int i = 0; i < 4; i++) {
      if (i >= nRules) break;
      if (ruleOn[i] && matches(i, sa, elev)) { color = ruleColor[i] / 255.0; return; }
    }
    return;
  }
  vec3 sum = vec3(0.0); float k = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= nRules) break;
    if (ruleOn[i] && matches(i, sa, elev)) { sum += ruleColor[i].rgb; k += 1.0; }
  }
  if (k > 0.0) color = vec4(floor(sum / k + 0.5) / 255.0, 1.0);
}`,

  // Danger: each 8 × 8 block's forecast (an index into the table, −1 none), the forecast's problems as numbers.
  danger: () => `${COMMON}
uniform sampler2D blocks;
uniform vec3 fcColor[${MAX_FORECASTS}];   // 0–255
uniform ivec2 fcProblems[${MAX_FORECASTS}]; // first, count
uniform ivec2 problem[${MAX_PROBLEMS}];    // aspect bits, band kind (0 all, 1 above, 2 below, 3 between, 4 outside)
uniform vec2 band[${MAX_PROBLEMS}];       // m (or lower, upper)
bool inBand(float e, int kind, vec2 b) {
  if (kind == 0) return true;
  if (kind == 1) return e >= b.x;
  if (kind == 2) return e <= b.x;
  if (kind == 3) return e >= b.x && e <= b.y;
  return e <= b.x || e >= b.y;
}
void main() {
  ivec2 p = pix();
  color = vec4(0.0);
  int fc = int(texelFetch(blocks, p / 8, 0).r);
  if (fc < 0) return;
  vec2 sa = slopeAspect(p);
  if (sa.x < 30.0) return;
  int s = sector(sa.y);
  float elev = el(p.x, p.y);
  int hits = 0;
  ivec2 r = fcProblems[fc];
  for (int k = 0; k < ${MAX_PROBLEMS}; k++) {
    if (k >= r.y) break;
    int i = r.x + k;
    if (((problem[i].x >> s) & 1) == 1 && inBand(elev, problem[i].y, band[i])) hits++;
  }
  if (hits > 0) color = vec4(fcColor[fc], min(230.0, 140.0 + 40.0 * float(hits))) / 255.0;
}`,

  // A height field (freezing level, a cloud base) against the terrain: shaded above, a line with a halo where the
  // terrain crosses it. For a layer (base and top), terrain above the top counts as below again.
  field: () => `${COMMON}${GRID}
uniform sampler2D va;
uniform sampler2D vb;
uniform bool isLayer;
uniform vec4 above, below, line, halo; // 0–255
// Terrain minus the field height at a pixel; false where there is none.
bool diff(int x, int y, out float d) {
  vec2 f;
  if (!gridPos(ivec2(x, y), f)) return false;
  float e = el(x, y);
  if (!isLayer) {
    float v = cubic(va, f.x, f.y);
    if (miss(v)) return false;
    d = e - v;
    return true;
  }
  // As core's sampleLayer.
  int x0 = int(floor(f.x)), y0 = int(floor(f.y));
  int x1 = min(x0 + 1, n.x - 1), y1 = min(y0 + 1, n.y - 1);
  float tx = f.x - float(x0), ty = f.y - float(y0);
  ivec2 c[4] = ivec2[4](ivec2(x0, y0), ivec2(x1, y0), ivec2(x0, y1), ivec2(x1, y1));
  float w[4] = float[4]((1.0 - tx) * (1.0 - ty), tx * (1.0 - ty), (1.0 - tx) * ty, tx * ty);
  float b = 0.0, wb = 0.0, thick = 0.0;
  for (int k = 0; k < 4; k++) {
    float lo = q(va, c[k].x, c[k].y), hi = q(vb, c[k].x, c[k].y);
    if (miss(lo) || miss(hi)) continue;
    b += lo * w[k]; wb += w[k]; thick += (hi - lo) * w[k];
  }
  if (wb == 0.0) return false;
  float lo = b / wb;
  d = e - lo;
  if (d > 0.0 && e > lo + thick) d = -1e-3;
  return true;
}
// As outline() on the CPU: a sign change to the right or below, inside the tile.
bool edge(int x, int y) {
  float v, w;
  if (!diff(x, y, v)) return false;
  if (x < ${SIZE - 1} && diff(x + 1, y, w) && (v > 0.0) != (w > 0.0)) return true;
  if (y < ${SIZE - 1} && diff(x, y + 1, w) && (v > 0.0) != (w > 0.0)) return true;
  return false;
}
void main() {
  ivec2 p = pix();
  vec4 c = vec4(0.0);
  if (edge(p.x, p.y)) c = line;
  else if ((p.x > 0 && edge(p.x - 1, p.y)) || (p.x < ${SIZE - 1} && edge(p.x + 1, p.y)) ||
           (p.y > 0 && edge(p.x, p.y - 1)) || (p.y < ${SIZE - 1} && edge(p.x, p.y + 1))) c = halo;
  float d;
  if (c.a == 0.0 && diff(p.x, p.y, d)) c = d > 0.0 ? above : below;
  color = c / 255.0;
}`,

  // Sun and shade. Mode 0: one band value everywhere (night, twilight); 1: the light model; 2: with cast shadows.
  // Colours from the sun table (contrast rows × 256 band values); the contrast row per 16 pixels of each row (cloud).
  sun: () => `${COMMON}
uniform int mode;
uniform float value;           // mode 0
uniform sampler2D lut;         // 256 × rows, RGBA8
uniform sampler2D rows;        // 16 × 256: the contrast row for each 16 pixels of each row
uniform vec4 sun;              // cos zenith, sin zenith, cos azimuth, sin azimuth
uniform float full;
uniform sampler2D slots;       // horizon tiles: their layers in dem, −1 missing
uniform ivec4 mosaic;          // x0, y0, nx, ny (tiles at the horizon zoom)
uniform vec3 origin;           // the tile's top-left in global pixels at the horizon zoom, horizon pixels per tile pixel
uniform vec4 march;            // tanA, maxDist, maxElev, step0
uniform vec2 dir;              // ray step per metre, in horizon pixels
const float AWAY0 = ${n1(SUN_BANDS.away[0])}, AWAY1 = ${n1(SUN_BANDS.away[1])};
const float SHADOW0 = ${n1(SUN_BANDS.shadow[0])}, SHADOW1 = ${n1(SUN_BANDS.shadow[1])};
const float LIT0 = ${n1(SUN_BANDS.lit[0])}, LIT1 = ${n1(SUN_BANDS.lit[1])};
float horizon(float gx, float gy) {
  int ix = int(floor(gx)), iy = int(floor(gy));
  int tx = (ix >> 8) - mosaic.x, ty = (iy >> 8) - mosaic.y;
  if (tx < 0 || ty < 0 || tx >= mosaic.z || ty >= mosaic.w) return -1e9;
  int s = int(texelFetch(slots, ivec2(tx, ty), 0).r);
  if (s < 0) return -1e9;
  return texelFetch(dem, ivec3(ix & 255, iy & 255, s), 0).r;
}
void main() {
  ivec2 p = pix();
  float v = value;
  if (mode > 0) {
    vec2 sa = radians(slopeAspect(p));
    float inc = sun.x * cos(sa.x) + sun.y * sin(sa.x) * (sun.z * cos(sa.y) + sun.w * sin(sa.y));
    // As core's sunValue: facing away, a ridge's shadow, lit.
    if (inc <= 0.0) v = AWAY1 + (AWAY1 - AWAY0) * max(-1.0, inc);
    else {
      bool lit = true;
      if (mode == 2) {
        float z0 = el(p.x, p.y);
        float gx = origin.x + (float(p.x) + 0.5) * origin.z, gy = origin.y + (float(p.y) + 0.5) * origin.z;
        float dist = march.w;
        for (int k = 0; k < 4000; k++) {
          if (dist > march.y) break;
          float ray = z0 + dist * march.x + 2.0;
          if (ray > march.z) break;
          if (horizon(gx + dir.x * dist, gy + dir.y * dist) > ray) { lit = false; break; }
          dist += march.w * (1.0 + dist / 2500.0);
        }
      }
      float q = min(1.0, inc / full);
      v = lit ? LIT0 + (LIT1 - LIT0) * q : SHADOW0 + (SHADOW1 - SHADOW0) * q;
    }
  }
  int row = int(texelFetch(rows, ivec2(p.x >> 4, p.y), 0).r);
  color = texelFetch(lut, ivec2(int(floor(v * 255.0 + 0.5)), row), 0);
}`,
};

/**
 * Rain or snow on the terrain: precipitation (mm of water) bicubic, its share of snow from the estimator's GLSL, the
 * snow colour for the same water as snow and the rain colour, mixed by that share (sleet).
 */
const phaseFrag = (glsl: string, inputs: number) => `${COMMON}${GRID}${SCALE('0')}${SCALE('1')}
uniform sampler2D va;
uniform sampler2D in0;
uniform sampler2D in1;
uniform float cmPerMm;
float snowFraction(float elevation, float inputs[2]) { return ${glsl}; }
void main() {
  ivec2 p = pix();
  color = vec4(0.0);
  vec2 f;
  if (!gridPos(p, f)) return;
  float mm = cubic(va, f.x, f.y);
  if (miss(mm) || !(mm >= 0.05)) return;
  float inputs[2] = float[2](0.0, 0.0);
  ${Array.from({ length: inputs }, (_, i) => `inputs[${i}] = cubic(in${i}, f.x, f.y); if (miss(inputs[${i}])) return;`).join('\n  ')}
  float s = snowFraction(el(p.x, p.y), inputs);
  vec4 sc = ${color('0', 'mm * cmPerMm')}, rc = ${color('1', 'mm')};
  vec4 c = s >= 1.0 ? sc : s <= 0.0 ? rc : floor(rc + (sc - rc) * s + 0.5);
  color = c / 255.0;
}`;

type Uniforms = {
  i(name: string, ...v: number[]): void;
  f(name: string, ...v: number[]): void;
  fa(name: string, v: Float32Array, size?: 1 | 2 | 3 | 4): void;
  ia(name: string, v: Int32Array, size?: 1 | 2): void;
  tex(name: string, unit: number, t: WebGLTexture): void;
  scale(suffix: string, s: Scale): void;
};

type Prog = { p: WebGLProgram; loc: Map<string, WebGLUniformLocation | null> };

export type GridTexture = { grid: GridGeometry; values: ArrayLike<number | null> };

/** The tile's place, for shaders that sample a weather grid. */
export type TilePlace = { mercNorth: number; mercSouth: number; west: number; east: number };

export class TerrainGl {
  private canvas = new OffscreenCanvas(SIZE, SIZE);
  private gl: WebGL2RenderingContext;
  private progs = new Map<string, Prog>();
  private dem: WebGLTexture;
  private slots = new Map<string, number>(); // elevation tile key → layer, oldest first
  private free: number[] = Array.from({ length: LAYERS }, (_, i) => i);
  private grids = new Map<ArrayLike<number | null>, WebGLTexture>(); // weather grids by identity, oldest first
  private small: WebGLTexture[] = [];
  /** For samplers a draw doesn't use: each needs a texture of its type on a unit of its own. */
  readonly dummy: WebGLTexture;

  constructor() {
    // Straight colours (as ImageData): the bitmap goes to MapLibre as the CPU's did.
    const gl = this.canvas.getContext('webgl2', {
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL2 is required');
    this.gl = gl;
    this.dem = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.dem);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R32F, SIZE, SIZE, LAYERS);
    this.nearest(gl.TEXTURE_2D_ARRAY);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.viewport(0, 0, SIZE, SIZE);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(gl.createVertexArray());
    this.dummy = this.texture(1, 1, new Float32Array([MISSING]));
  }

  get lost() {
    return this.gl.isContextLost();
  }

  private nearest(target: number) {
    const gl = this.gl;
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Forget every elevation tile (the elevation source changed: online ↔ offline pack). */
  clearDem() {
    this.free = Array.from({ length: LAYERS }, (_, i) => i);
    this.slots.clear();
  }

  /** The layer holding an elevation tile, uploading it if needed. `keep`: layers this draw uses. */
  demLayer(key: string, elev: Float32Array, keep: Set<number>): number {
    let l = this.slots.get(key);
    if (l !== undefined) {
      this.slots.delete(key); // most recently used last
      this.slots.set(key, l);
      keep.add(l);
      return l;
    }
    l = this.free.pop();
    if (l === undefined)
      for (const [k, v] of this.slots) {
        if (keep.has(v)) continue;
        this.slots.delete(k);
        l = v;
        break;
      }
    if (l === undefined) throw new Error('elevation texture full');
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.dem);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, l, SIZE, SIZE, 1, gl.RED, gl.FLOAT, elev);
    this.slots.set(key, l);
    keep.add(l);
    return l;
  }

  /** A weather grid as a texture of numbers, uploaded once per array (the worker gets new arrays with each hour). */
  gridTexture(g: GridGeometry, values: ArrayLike<number | null>): WebGLTexture {
    let t = this.grids.get(values);
    if (t) return t;
    const data = new Float32Array(g.nx * g.ny);
    for (let k = 0; k < data.length; k++) {
      const v = values[k];
      data[k] = v == null || Number.isNaN(v) ? MISSING : v;
    }
    t = this.texture(g.nx, g.ny, data);
    this.grids.set(values, t);
    if (this.grids.size > 8) {
      const [k, old] = this.grids.entries().next().value!;
      this.grids.delete(k);
      this.gl.deleteTexture(old);
    }
    return t;
  }

  /** A small texture of numbers (32-bit floats, one per texel), or of RGBA bytes; freed after the next draw. */
  texture(w: number, h: number, data: Float32Array | Uint8Array, keep = true): WebGLTexture {
    const gl = this.gl,
      t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, t);
    this.nearest(gl.TEXTURE_2D);
    if (data instanceof Float32Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, w, h, 0, gl.RED, gl.FLOAT, data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    if (!keep) this.small.push(t);
    return t;
  }

  deleteTexture(t: WebGLTexture) {
    this.gl.deleteTexture(t);
  }

  private program(key: string, frag: () => string): Prog {
    let pr = this.progs.get(key);
    if (pr) return pr;
    const gl = this.gl;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(`terrain shader ${key}: ${gl.getShaderInfoLog(s)}`);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, frag()));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(`terrain program ${key}: ${gl.getProgramInfoLog(p)}`);
    pr = { p, loc: new Map() };
    this.progs.set(key, pr);
    return pr;
  }

  /** A transparent tile. */
  empty(): Promise<ImageBitmap> {
    return createImageBitmap(new ImageData(SIZE, SIZE));
  }

  private read(): Promise<ImageBitmap> {
    const gl = this.gl,
      px = new Uint8ClampedArray(SIZE * SIZE * 4);
    gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, px);
    // Premultiplied, said outright: MapLibre draws rasters as premultiplied, and a WebGL upload takes an ImageBitmap's
    // pixels as they are. Left to the browser ('default'), Chrome and Safari premultiply but Firefox doesn't, and there
    // a pale, mostly see-through colour (light precipitation) came out as solid white.
    return createImageBitmap(new ImageData(px, SIZE, SIZE), { premultiplyAlpha: 'premultiply' });
  }

  /**
   * Draw one tile: `kind` is an overlay above, or 'phase' with the estimator's GLSL. `tile` is this tile's elevation
   * layer; `set` gives the overlay its numbers.
   */
  draw(
    kind: string,
    tile: number,
    pixM: number,
    set: (u: Uniforms) => void,
    phase?: { id: string; glsl: string; inputs: number },
  ): Promise<ImageBitmap> {
    const gl = this.gl;
    const pr = phase
      ? this.program(`phase/${phase.id}`, () => phaseFrag(phase.glsl, phase.inputs))
      : this.program(kind, FRAG[kind]);
    gl.useProgram(pr.p);
    const loc = (name: string) => {
      if (!pr.loc.has(name)) pr.loc.set(name, gl.getUniformLocation(pr.p, name));
      return pr.loc.get(name)!;
    };
    const u: Uniforms = {
      i: (name, ...v) => {
        const l = loc(name);
        if (v.length === 1) gl.uniform1i(l, v[0]);
        else if (v.length === 2) gl.uniform2i(l, v[0], v[1]);
        else gl.uniform4i(l, v[0], v[1], v[2], v[3]);
      },
      f: (name, ...v) => {
        const l = loc(name);
        if (v.length === 1) gl.uniform1f(l, v[0]);
        else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
        else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
        else gl.uniform4f(l, v[0], v[1], v[2], v[3]);
      },
      fa: (name, v, size = 1) => {
        const l = loc(`${name}[0]`) ?? loc(name);
        if (size === 1) gl.uniform1fv(l, v);
        else if (size === 2) gl.uniform2fv(l, v);
        else if (size === 3) gl.uniform3fv(l, v);
        else gl.uniform4fv(l, v);
      },
      ia: (name, v, size = 1) => {
        const l = loc(`${name}[0]`) ?? loc(name);
        if (size === 1) gl.uniform1iv(l, v);
        else gl.uniform2iv(l, v);
      },
      tex: (name, unit, t) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.uniform1i(loc(name), unit);
      },
      scale: (s, scale) => {
        const stops = scale.stops.slice(0, MAX_STOPS);
        const sv = new Float32Array(MAX_STOPS),
          sc = new Float32Array(4 * MAX_STOPS);
        stops.forEach(([v, c], k) => {
          sv[k] = v;
          sc.set(hexToRgba(c), 4 * k);
        });
        u.fa(`sv${s}`, sv);
        u.fa(`sc${s}`, sc, 4);
        u.i(`cnt${s}`, stops.length);
        u.i(`cls${s}`, scale.mode === 'classes' ? 1 : 0);
      },
    };
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.dem);
    gl.uniform1i(loc('dem'), 0);
    u.i('tile', tile);
    u.f('pixM', pixM);
    set(u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    for (const t of this.small.splice(0)) gl.deleteTexture(t);
    return this.read();
  }
}

/** Grid uniforms for the field and phase shaders: the grid's box and size, and where the tile lies. */
export function gridUniforms(u: Uniforms, g: GridGeometry, t: TilePlace) {
  u.i('n', g.nx, g.ny);
  u.f('box', g.bbox.west, g.bbox.east, g.bbox.south, g.bbox.north);
  u.f('merc', t.mercNorth, t.mercSouth);
  u.f('lonX', t.west, t.east);
}

/** Aspects as bits, from N (bit 0) clockwise. */
export const aspectBits = (aspects: readonly string[]) =>
  aspects.reduce((m, a) => m | (1 << ASPECTS.indexOf(a as (typeof ASPECTS)[number])), 0);

export { hexToRgba };
