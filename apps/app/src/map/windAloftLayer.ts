// Wind aloft in 3D, drawn the way the wind direction setting says, at real heights (times the terrain's exaggeration)
// and coloured by the wind scale. A WebGL custom layer in 3D mode, so it shares the terrain's depth: mountains hide
// what is behind them.
// - A wind profile per column, as in fluid dynamics: a dashed line stands from the terrain up to the highest symbol,
//   and at each altitude an arrow starts from the line and points where the wind goes (longer = stronger), or a barb's
//   staff runs from the line towards where the wind comes from (feathers in knots like the 2D barbs). Thin lines in
//   the map's ink (black, white on imagery, red at night) with a halo in the wind's colour. Each is one flat shape
//   turned about its own axis to face the camera; widths are in screen pixels. Symbols near the terrain are left out
//   before they get here.
// - Particles drift with the wind at each altitude, trailing a fading tail, at a speed set by the time between frames
//   (not the frame rate). They start evenly over the screen, fade in, and when one comes near the terrain or leaves
//   the view its tail runs out and fades before it starts again elsewhere. Tails are ribbons turned to face the
//   camera, about 1.6 px wide at any distance.
import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';
import { sampleField, scaleColor, type AloftArrow, type Scale } from '@snowy/core';
import { KNOTS } from './wind';
import { ALOFT_CLEAR, type AloftField } from '../windAloft';

const VS = `
attribute vec3 a_pos;
attribute vec4 a_color;
uniform mat4 u_matrix;
varying vec4 v_color;
void main() {
  gl_Position = u_matrix * vec4(a_pos, 1.0);
  v_color = a_color;
}`;
const FS = `
precision mediump float;
varying vec4 v_color;
void main() { gl_FragColor = v_color; }`;

type Tri = [number, number][];
/** A line from a to b as two triangles, w wide. */
function seg(a: [number, number], b: [number, number], w: number): Tri {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * w / 2, ny = (dx / l) * w / 2;
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] + nx, a[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
}

/**
 * A barb in its own units: x from the point (0) up the staff towards where the wind comes from (1), y to the right
 * looking up the staff, lines W wide. Pennant 50 kt, barb 10, half barb 5; calm is a ring.
 */
function barb(kt: number, W: number): Tri {
  kt = Math.min(150, Math.round(kt / 5) * 5);
  const step = 0.14, len = 0.42, out: Tri = [];
  if (kt < 5) {
    for (let k = 0; k < 10; k++) {
      const a = (k * Math.PI) / 5, b = ((k + 1) * Math.PI) / 5;
      out.push(...seg([0.12 * Math.cos(a), 0.12 * Math.sin(a)], [0.12 * Math.cos(b), 0.12 * Math.sin(b)], W));
    }
  } else {
    out.push(...seg([0, 0], [1, 0], W));
    const pennants = Math.floor(kt / 50), rest = kt - pennants * 50, full = Math.floor(rest / 10), half = rest - full * 10 >= 5;
    let x = 1;
    for (let k = 0; k < pennants; k++, x -= step + 0.03) out.push([x, 0], [x + 0.03, len], [x - step, 0]);
    for (let k = 0; k < full; k++, x -= step) out.push(...seg([x, 0], [x + 0.12, len], W));
    if (half) {
      if (!pennants && !full) x -= step;
      out.push(...seg([x, 0], [x + 0.06, len / 2], W));
    }
  }
  return out;
}

/**
 * An arrow from its tail (0) to its tip (1), in shape units: a shaft w wide, a head hl long and 2·hw wide, all grown
 * by g on every side (for the halo).
 */
function arrowShape(w: number, hl: number, hw: number, g = 0): Tri {
  const y = w / 2 + g, x1 = 1 - hl;
  return [[-g, -y], [x1, -y], [x1, y], [-g, -y], [x1, y], [-g, y], [x1 - g, -(hw + g)], [1 + 2 * g, 0], [x1 - g, hw + g]];
}

/** A symbol to draw: where its column is, which way, how long, its colour; `top` draws the column's line. */
type Sym = { lon: number; lat: number; alt: number; ground: number; ax: number; ay: number; lenM: number; style: 'arrows' | 'barbs'; kt: number; col: number[]; top: boolean };
/** In screen pixels: the ink line, the halo on each side of it, the arrow head's length and half width. */
const INK_PX = 1.6, HALO_PX = 2.2, HEAD_PX = 9, HEAD_W_PX = 4;

type Particle = {
  lon: number; lat: number; l: number;
  /** Frames (at 60 fps) since it started; it dies at LIFE. */
  age: number;
  /** Frames since it started, for the fade-in. */
  alive: number;
  /** Stopped: the tail runs out, then it starts again. */
  dying: boolean;
  /** Mercator x, y of the tail, newest last; the height comes from the altitude and the terrain's exaggeration now. */
  trail: number[];
};
const TRAIL = 16, PARTICLES = 1400, LIFE = 140, FADE_IN = 12;

/** The inverse of a 4 × 4 matrix (column-major), or undefined. */
function invert(m: ArrayLike<number>): Float64Array | undefined {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = Array.from(m);
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return undefined;
  const d = 1 / det;
  return Float64Array.of(
    (a11 * b11 - a12 * b10 + a13 * b09) * d, (a02 * b10 - a01 * b11 - a03 * b09) * d, (a31 * b05 - a32 * b04 + a33 * b03) * d, (a22 * b04 - a21 * b05 - a23 * b03) * d,
    (a12 * b08 - a10 * b11 - a13 * b07) * d, (a00 * b11 - a02 * b08 + a03 * b07) * d, (a32 * b02 - a30 * b05 - a33 * b01) * d, (a20 * b05 - a22 * b02 + a23 * b01) * d,
    (a10 * b10 - a11 * b08 + a13 * b06) * d, (a01 * b08 - a00 * b10 - a03 * b06) * d, (a30 * b04 - a31 * b02 + a33 * b00) * d, (a21 * b02 - a20 * b04 - a23 * b00) * d,
    (a11 * b07 - a10 * b09 - a12 * b06) * d, (a00 * b09 - a01 * b07 + a02 * b06) * d, (a31 * b01 - a30 * b03 - a32 * b00) * d, (a20 * b03 - a21 * b01 + a22 * b00) * d,
  );
}

export class WindAloftLayer implements CustomLayerInterface {
  readonly id = 'wind-aloft';
  readonly type = 'custom';
  readonly renderingMode = '3d';
  private program?: WebGLProgram;
  private buffer?: WebGLBuffer;
  private count = 0;
  private data?: Float32Array;
  private map?: MlMap;
  private gl?: WebGLRenderingContext | WebGL2RenderingContext;
  private field?: AloftField;
  private scale?: Scale;
  private ps: Particle[] = [];
  /** Particle vertices, reused frame to frame. */
  private pbuf = new Float32Array(PARTICLES * (TRAIL - 1) * 6 * 7);

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.gl = gl;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    this.program = p;
    this.buffer = gl.createBuffer()!;
    if (this.data) this.upload(gl);
  }

  /** Nothing drawn. */
  clear() {
    this.field = undefined;
    this.syms = undefined;
    this.under = 0;
    this.ps = [];
    this.setData(new Float32Array(0));
  }

  private syms?: Sym[];
  /** Vertices of the edges and height lines (drawn first, without writing depth); the rest are the symbols. */
  private under = 0;

  private ink = [0, 0, 0, 1];

  /**
   * Arrows or barbs (with the ground under each, m): their length (m) at full speed, the ink colour (CSS hex). Built
   * each frame to face the camera.
   */
  setSymbols(arrows: (AloftArrow & { ground: number })[], style: 'arrows' | 'barbs', scale: Scale, lengthM: number, ink = '#000') {
    this.field = undefined;
    this.ps = [];
    const h = ink.replace('#', ''), n = (i: number) => parseInt(h.length === 3 ? h[i] + h[i] : h.slice(2 * i, 2 * i + 2), 16) / 255;
    this.ink = [n(0), n(1), n(2), 1];
    // The highest symbol of each column carries the column's line.
    const top = new Map<string, number>();
    for (const a of arrows) { const k = `${a.lon},${a.lat}`; top.set(k, Math.max(top.get(k) ?? -Infinity, a.z)); }
    this.syms = arrows.map((a) => {
      const r = (a.fromDeg * Math.PI) / 180, fe = Math.sin(r), fn = Math.cos(r); // towards where it comes from
      // Axis in mercator (y grows south): arrows along the wind, barbs into it.
      return {
        lon: a.lon, lat: a.lat, alt: a.z, ground: a.ground, style, kt: a.speed * KNOTS, top: top.get(`${a.lon},${a.lat}`) === a.z,
        col: [...this.color(scale, a.speed).slice(0, 3), 0.95],
        ...(style === 'arrows'
          ? { ax: -fe, ay: fn, lenM: lengthM * (0.35 + 0.65 * Math.min(1, a.speed / 25)) } // calm air gets a short arrow
          : { ax: fe, ay: -fn, lenM: lengthM * 0.8 }),
      };
    });
    this.builtFor = '';
    this.map?.triggerRepaint();
  }

  /** The symbols' vertices for this camera: edges and height lines first, then the symbols. */
  private builtFor = '';
  private buildSymbols(matrix: ArrayLike<number>, fov: number) {
    const m = this.map!, ex = m.getTerrain()?.exaggeration ?? 1;
    // Only when the camera moved (or the symbols changed): the frame being drawn needs no other.
    const key = `${Array.from(matrix).join()}|${ex}`;
    if (key === this.builtFor) return;
    this.builtFor = key;
    const inv = invert(matrix);
    if (!inv) return;
    const ew = inv[15] || 1e-12, eye = [inv[12] / ew, inv[13] / ew, inv[14] / ew];
    const pxAt1 = (2 * Math.tan(fov / 2)) / Math.max(1, m.getCanvas().clientHeight);
    const under: number[] = [], over: number[] = [];
    for (const s of this.syms!) {
      const c = maplibregl.MercatorCoordinate.fromLngLat([s.lon, s.lat], s.alt * ex), mpu = c.meterInMercatorCoordinateUnits();
      const len = s.lenM * mpu;
      const vx = c.x - eye[0], vy = c.y - eye[1], vz = c.z - eye[2], dist = Math.hypot(vx, vy, vz);
      // Across the axis and the line of sight, on the axis's right where it is level (feathers keep their side).
      let sx = s.ay * vz, sy = -s.ax * vz, sz = s.ax * vy - s.ay * vx;
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx /= sl; sy /= sl; sz /= sl;
      if (sx * -s.ay + sy * s.ax < 0) { sx = -sx; sy = -sy; sz = -sz; }
      const put = (out: number[], shape: Tri, col: number[]) => {
        for (const [u, v] of shape) out.push(c.x + (s.ax * u + sx * v) * len, c.y + (s.ay * u + sy * v) * len, c.z + sz * v * len, ...col);
      };
      // Pixels into shape units (the symbol's length is 1).
      const px = (pxAt1 * dist) / len, w = INK_PX * px, g = HALO_PX * px;
      if (s.style === 'arrows') {
        const hl = Math.min(0.45, HEAD_PX * px), hw = Math.min(0.2, HEAD_W_PX * px);
        put(under, arrowShape(w, hl, hw, g), s.col);
        put(over, arrowShape(w, hl, hw), this.ink);
      } else {
        put(under, barb(s.kt, w + 2 * g), s.col);
        put(over, barb(s.kt, w), this.ink);
      }
      if (!s.top) continue;
      // The column: dashed (3 px on, 3 off), 1.5 px wide, from the highest symbol down to the terrain, facing the camera.
      const stem = [...this.ink.slice(0, 3), 0.6];
      let hx = -vy, hy = vx;
      const hl = Math.hypot(hx, hy) || 1, half = 0.75 * pxAt1 * dist;
      hx *= half / hl; hy *= half / hl;
      const zg = c.z - (s.alt - s.ground) * ex * mpu, dash = 3 * pxAt1 * dist;
      for (let z = c.z; z > zg; z -= 2 * dash) {
        const z1 = Math.max(zg, z - dash);
        under.push(c.x - hx, c.y - hy, z, ...stem, c.x + hx, c.y + hy, z, ...stem, c.x + hx, c.y + hy, z1, ...stem,
          c.x - hx, c.y - hy, z, ...stem, c.x + hx, c.y + hy, z1, ...stem, c.x - hx, c.y - hy, z1, ...stem);
      }
    }
    this.under = under.length / 7;
    this.setData(new Float32Array([...under, ...over]), false);
  }

  /** Particles drifting in this field; animated from here on. */
  setParticles(field: AloftField, scale: Scale) {
    this.syms = undefined;
    this.under = 0;
    const fresh = this.field?.grid !== field.grid || this.field.alts.join() !== field.alts.join();
    this.field = field;
    this.scale = scale;
    if (fresh) this.ps = [];
    this.last = 0;
    this.map?.triggerRepaint();
  }

  private color(scale: Scale, speed: number) {
    const [r, g, b, al] = scaleColor(scale, speed);
    return [r / 255, g / 255, b / 255, Math.max(0.75, al / 255)];
  }

  private setData(d: Float32Array, repaint = true) {
    this.data = d;
    this.count = d.length / 7;
    if (this.gl && this.buffer) this.upload(this.gl);
    if (repaint) this.map?.triggerRepaint();
  }

  private upload(gl: WebGLRenderingContext | WebGL2RenderingContext) {
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer!);
    gl.bufferData(gl.ARRAY_BUFFER, this.data!, gl.DYNAMIC_DRAW);
  }

  /** A fresh particle at a random point of the screen that lies over the grid (a few tries), at a random altitude. */
  private spawn(p: Particle) {
    const f = this.field!, m = this.map!, c = m.getCanvas(), g = f.grid.bbox;
    p.dying = false;
    p.trail = [];
    p.alive = 0;
    p.age = Math.random() * LIFE * 0.6;
    p.l = Math.floor(Math.random() * f.alts.length);
    for (let k = 0; k < 6; k++) {
      const ll = m.unproject([Math.random() * c.clientWidth, Math.random() * c.clientHeight]);
      if (ll.lng >= g.west && ll.lng <= g.east && ll.lat >= g.south && ll.lat <= g.north) {
        p.lon = ll.lng;
        p.lat = ll.lat;
        return true;
      }
    }
    p.dying = true; // nowhere over the grid on screen: try again next frame
    return false;
  }

  private last = 0;

  /** Move the particles by the time since the last frame and build their tails, facing the camera. */
  private stepParticles(matrix: ArrayLike<number>, fov: number) {
    const f = this.field!, m = this.map!;
    if (!f.alts.length) return this.setData(new Float32Array(0));
    const now = performance.now(), dt = this.last ? Math.min(3, Math.max(0.1, (now - this.last) / (1000 / 60))) : 1;
    this.last = now;
    const ex = m.getTerrain()?.exaggeration ?? 1;
    const zoom = m.getZoom();
    // The camera, in mercator: the point the matrix sends to w = 0.
    const inv = invert(matrix);
    if (!inv) return;
    const ew = inv[15] || 1e-12;
    const eye = [inv[12] / ew, inv[13] / ew, inv[14] / ew];
    // One screen pixel at distance 1 (mercator units), from the vertical field of view.
    const pxAt1 = (2 * Math.tan(fov / 2)) / Math.max(1, m.getCanvas().clientHeight);
    const M = matrix;
    const onScreen = (x: number, y: number, z: number) => {
      const w = M[3] * x + M[7] * y + M[11] * z + M[15];
      if (w <= 0) return false;
      const cx = (M[0] * x + M[4] * y + M[8] * z + M[12]) / w, cy = (M[1] * x + M[5] * y + M[9] * z + M[13]) / w;
      return cx > -1.1 && cx < 1.1 && cy > -1.1 && cy < 1.1;
    };
    while (this.ps.length < PARTICLES) {
      const p: Particle = { lon: 0, lat: 0, l: 0, age: 0, alive: 0, dying: true, trail: [] };
      this.ps.push(p);
    }
    const out = this.pbuf;
    let o = 0;
    const put = (x: number, y: number, z: number, r: number, g: number, b: number, a: number) => {
      out[o++] = x; out[o++] = y; out[o++] = z; out[o++] = r; out[o++] = g; out[o++] = b; out[o++] = a;
    };
    for (const p of this.ps) {
      // Dying: the tail runs out from its end (two points a frame), then the particle starts again.
      if (p.dying) {
        p.trail.splice(0, 6);
        if (p.trail.length < 4 && !this.spawn(p)) continue;
      }
      const alt = f.alts[p.l];
      const c0 = maplibregl.MercatorCoordinate.fromLngLat([p.lon, p.lat], alt * ex);
      const z = c0.z;
      const u = sampleField(f.grid, f.u[p.l], p.lat, p.lon), v = sampleField(f.grid, f.v[p.l], p.lat, p.lon);
      if (!p.dying) {
        p.age += dt;
        p.alive += dt;
        if (p.age > LIFE || !Number.isFinite(u) || !Number.isFinite(v) || f.ground(p.lat, p.lon) + ALOFT_CLEAR > alt || !onScreen(c0.x, c0.y, z)) {
          p.dying = true;
        } else {
          // ~0.12 px per m/s per 60th of a second on screen at the map centre's zoom, like the particles on the ground.
          const cos = Math.cos((p.lat * Math.PI) / 180), mpp = (40075016.686 * cos) / (512 * 2 ** zoom), k = 0.12 * mpp * dt;
          p.lon += (u * k) / (111320 * cos);
          p.lat += (v * k) / 110540;
          const c = maplibregl.MercatorCoordinate.fromLngLat([p.lon, p.lat]);
          p.trail.push(c.x, c.y);
          if (p.trail.length > TRAIL * 2) p.trail.splice(0, 2);
        }
      }
      const n = p.trail.length / 2;
      if (n < 2) continue;
      const [r, g, b] = this.color(this.scale!, Number.isFinite(u) && Number.isFinite(v) ? Math.hypot(u, v) : 0);
      // In over FADE_IN frames; out as the tail runs out.
      const fade = Math.min(1, p.alive / FADE_IN) * (p.dying ? n / TRAIL : 1);
      for (let i = 1; i < n; i++) {
        const x0 = p.trail[i * 2 - 2], y0 = p.trail[i * 2 - 1], x1 = p.trail[i * 2], y1 = p.trail[i * 2 + 1];
        // Across the segment and across the line of sight: the ribbon faces the camera.
        const dx = x1 - x0, dy = y1 - y0, vx = x1 - eye[0], vy = y1 - eye[1], vz = z - eye[2];
        let sx = dy * vz, sy = -dx * vz, sz = dx * vy - dy * vx;
        const sl = Math.hypot(sx, sy, sz), dist = Math.hypot(vx, vy, vz);
        if (!sl) continue;
        const half = 0.8 * pxAt1 * dist; // half of ~1.6 px
        sx *= half / sl; sy *= half / sl; sz *= half / sl;
        const A = ((i - 1) / (n - 1)) * fade, B = (i / (n - 1)) * fade;
        put(x0 + sx, y0 + sy, z + sz, r, g, b, A); put(x1 + sx, y1 + sy, z + sz, r, g, b, B); put(x1 - sx, y1 - sy, z - sz, r, g, b, B);
        put(x0 + sx, y0 + sy, z + sz, r, g, b, A); put(x1 - sx, y1 - sy, z - sz, r, g, b, B); put(x0 - sx, y0 - sy, z - sz, r, g, b, A);
      }
    }
    this.setData(out.subarray(0, o));
  }

  prerender(_gl: WebGLRenderingContext | WebGL2RenderingContext, opts: CustomRenderMethodInput) {
    const matrix = opts.defaultProjectionData.mainMatrix as ArrayLike<number>;
    if (this.field) this.stepParticles(matrix, opts.fov);
    else if (this.syms) this.buildSymbols(matrix, opts.fov);
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, opts: CustomRenderMethodInput) {
    if (this.field) this.map?.triggerRepaint(); // keep the particles moving
    if (!this.program || !this.count) return;
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.program, 'u_matrix'), false, new Float32Array(opts.defaultProjectionData.mainMatrix as ArrayLike<number>));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer!);
    const pos = gl.getAttribLocation(this.program, 'a_pos'), col = gl.getAttribLocation(this.program, 'a_color');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(col);
    gl.vertexAttribPointer(col, 4, gl.FLOAT, false, 28, 12);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    // Edges and height lines, then the symbols over them; fading trails shouldn't hide each other.
    gl.depthMask(false);
    if (this.under) gl.drawArrays(gl.TRIANGLES, 0, this.under);
    gl.depthMask(!this.field);
    gl.drawArrays(gl.TRIANGLES, this.under, this.count - this.under);
    gl.depthMask(true);
  }
}

