// Wind aloft in 3D, drawn the way the wind direction setting says, at real heights (times the terrain's exaggeration)
// and coloured by the wind scale. A WebGL custom layer in 3D mode, so it shares the terrain's depth: mountains hide
// what is behind them.
// - Arrows point where the wind goes; barbs point where it comes from, feathers in knots like the 2D barbs. Each is
//   two flat shapes crossed along its axis (one lying flat, one standing), so it reads from above and from the side.
//   Symbols near the terrain are left out before they get here.
// - Particles drift with the wind at each altitude, trailing a fading tail; one that comes near the terrain or leaves
//   the grid starts again elsewhere in view.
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
/** The arrow in its own units: x along the wind (tail −0.5, tip +0.5), y across. Triangles. */
const ARROW: Tri = [
  [-0.5, -0.05], [0.15, -0.05], [0.15, 0.05], [-0.5, -0.05], [0.15, 0.05], [-0.5, 0.05],
  [0.15, -0.2], [0.5, 0], [0.15, 0.2],
];

/** A line from a to b as two triangles, w wide. */
function seg(a: [number, number], b: [number, number], w: number): Tri {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * w / 2, ny = (dx / l) * w / 2;
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] + nx, a[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
}

/**
 * A barb in its own units: x from the point (0) up the staff towards where the wind comes from (1), y to the right
 * looking up the staff. Pennant 50 kt, barb 10, half barb 5; calm is a ring. Cached per 5 kt.
 */
const barbs = new Map<number, Tri>();
function barb(kt: number): Tri {
  kt = Math.min(150, Math.round(kt / 5) * 5);
  const hit = barbs.get(kt);
  if (hit) return hit;
  const W = 0.05, step = 0.14, len = 0.42, out: Tri = [];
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
  barbs.set(kt, out);
  return out;
}

type Particle = { lon: number; lat: number; l: number; age: number; trail: number[] /* mercator x,y,z, newest last */ };
const TRAIL = 16, PARTICLES = 1400, LIFE = 140;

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
    this.ps = [];
    this.setData(new Float32Array(0));
  }

  /** Arrows or barbs: their length (m) at full speed, and the terrain's exaggeration (heights scale with it). */
  setSymbols(arrows: AloftArrow[], style: 'arrows' | 'barbs', scale: Scale, lengthM: number, exaggeration: number) {
    this.field = undefined;
    this.ps = [];
    const out: number[] = [];
    for (const a of arrows) {
      const c = maplibregl.MercatorCoordinate.fromLngLat([a.lon, a.lat], a.z * exaggeration);
      const m = c.meterInMercatorCoordinateUnits();
      const r = (a.fromDeg * Math.PI) / 180, fe = Math.sin(r), fn = Math.cos(r); // towards where it comes from
      // Axis and its right-hand side, in mercator (y grows south).
      let ax: number, ay: number, len: number, shape: Tri;
      if (style === 'arrows') {
        len = lengthM * (0.35 + 0.65 * Math.min(1, a.speed / 25)) * m; // calm air gets a short arrow
        (ax = -fe), (ay = fn), (shape = ARROW);
      } else {
        len = lengthM * 0.8 * m;
        (ax = fe), (ay = -fn), (shape = barb(a.speed * KNOTS));
      }
      const rx = -ay, ry = ax; // right of the axis, on the map
      const col = this.color(scale, a.speed);
      for (const standing of [false, true])
        for (const [u, v] of shape)
          out.push(c.x + (ax * u + (standing ? 0 : rx * v)) * len, c.y + (ay * u + (standing ? 0 : ry * v)) * len,
            c.z + (standing ? v * len : 0), ...col);
    }
    this.setData(new Float32Array(out));
  }

  /** Particles drifting in this field; animated from here on. */
  setParticles(field: AloftField, scale: Scale) {
    const fresh = this.field?.grid !== field.grid || this.field.alts.join() !== field.alts.join();
    this.field = field;
    this.scale = scale;
    if (fresh) this.ps = [];
    this.map?.triggerRepaint();
  }

  private color(scale: Scale, speed: number) {
    const [r, g, b, al] = scaleColor(scale, speed);
    return [r / 255, g / 255, b / 255, Math.max(0.75, al / 255)];
  }

  private setData(d: Float32Array) {
    this.data = d;
    this.count = d.length / 7;
    if (this.gl && this.buffer) this.upload(this.gl);
    this.map?.triggerRepaint();
  }

  private upload(gl: WebGLRenderingContext | WebGL2RenderingContext) {
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer!);
    gl.bufferData(gl.ARRAY_BUFFER, this.data!, gl.DYNAMIC_DRAW);
  }

  /** Where particles may start: the view, clipped to the grid. */
  private spawnBox() {
    const b = this.map!.getBounds(), g = this.field!.grid.bbox;
    const box = { w: Math.max(b.getWest(), g.west), e: Math.min(b.getEast(), g.east), s: Math.max(b.getSouth(), g.south), n: Math.min(b.getNorth(), g.north) };
    return box.w < box.e && box.s < box.n ? box : undefined;
  }

  /** Move the particles one frame and build their trails. */
  private stepParticles() {
    const f = this.field!, m = this.map!, box = this.spawnBox();
    if (!box || !f.alts.length) return this.setData(new Float32Array(0));
    const ex = m.getTerrain()?.exaggeration ?? 1;
    const zoom = m.getZoom();
    while (this.ps.length < PARTICLES) this.ps.push({ lon: 0, lat: 0, l: 0, age: LIFE, trail: [] });
    const out = this.pbuf;
    let o = 0;
    const put = (x: number, y: number, z: number, r: number, g: number, b: number, a: number) => {
      out[o++] = x; out[o++] = y; out[o++] = z; out[o++] = r; out[o++] = g; out[o++] = b; out[o++] = a;
    };
    for (const p of this.ps) {
      const z = f.alts[p.l];
      const u = sampleField(f.grid, f.u[p.l], p.lat, p.lon), v = sampleField(f.grid, f.v[p.l], p.lat, p.lon);
      if (++p.age > LIFE || !Number.isFinite(u) || !Number.isFinite(v) || f.ground(p.lat, p.lon) + ALOFT_CLEAR > z
        || p.lon < box.w || p.lon > box.e || p.lat < box.s || p.lat > box.n) {
        p.lon = box.w + Math.random() * (box.e - box.w);
        p.lat = box.s + Math.random() * (box.n - box.s);
        p.l = Math.floor(Math.random() * f.alts.length);
        p.age = Math.floor(Math.random() * LIFE * 0.6);
        p.trail = [];
        continue;
      }
      // ~0.12 px per frame per m/s on screen, like the particles on the ground.
      const cos = Math.cos((p.lat * Math.PI) / 180), mpp = (40075016.686 * cos) / (512 * 2 ** zoom), k = 0.12 * mpp;
      p.lon += (u * k) / (111320 * cos);
      p.lat += (v * k) / 110540;
      const c = maplibregl.MercatorCoordinate.fromLngLat([p.lon, p.lat], z * ex);
      p.trail.push(c.x, c.y, c.z);
      if (p.trail.length > TRAIL * 3) p.trail.splice(0, 3);
      const [r, g, b] = this.color(this.scale!, Math.hypot(u, v));
      const w = 1.6 * mpp * c.meterInMercatorCoordinateUnits(); // ~1.6 px wide
      const n = p.trail.length / 3;
      for (let i = 1; i < n; i++) {
        const x0 = p.trail[i * 3 - 3], y0 = p.trail[i * 3 - 2], x1 = p.trail[i * 3], y1 = p.trail[i * 3 + 1], zz = p.trail[i * 3 + 2];
        const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * w, ny = (dx / l) * w;
        const a0 = (i - 1) / (n - 1), a1 = i / (n - 1), fade = Math.min(1, (LIFE - p.age) / 20);
        const A = a0 * fade, B = a1 * fade;
        // A flat ribbon: the trail as it moves over the map.
        put(x0 + nx, y0 + ny, zz, r, g, b, A); put(x1 + nx, y1 + ny, zz, r, g, b, B); put(x1 - nx, y1 - ny, zz, r, g, b, B);
        put(x0 + nx, y0 + ny, zz, r, g, b, A); put(x1 - nx, y1 - ny, zz, r, g, b, B); put(x0 - nx, y0 - ny, zz, r, g, b, A);
      }
    }
    this.setData(out.subarray(0, o));
  }

  prerender() {
    if (this.field) this.stepParticles();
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
    gl.depthMask(!this.field); // fading trails shouldn't hide each other
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.drawArrays(gl.TRIANGLES, 0, this.count);
    gl.depthMask(true);
  }
}

