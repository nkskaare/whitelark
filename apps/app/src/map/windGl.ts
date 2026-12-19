// The wind on the ground, on the graphics card (docs/PLAN-performance.md, step 5). The hour's wind goes up once as a
// texture (direction and speed per grid cell); everything else is worked out from it per frame:
// - Arrows and barbs: a MapLibre custom layer in the wind symbols' place in the layer order. One icon per grid cell
//   from an atlas (windGlyph.ts), picked and turned in the shader: longer arrows for stronger wind, barbs in knots,
//   lying flat on the map, a fixed size in screen pixels at the map's centre. Zoomed out they thin to every 2nd, 4th…
//   cell (windStride), so they never crowd. A time step uploads one small texture; nothing is laid out again.
// - Particles: their own WebGL2 canvas over the map (as before), so their animation doesn't make the whole map draw
//   every frame. Positions live in a buffer the shader moves each frame (transform feedback) through the wind,
//   at a screen speed proportional to the wind; each draws as a short streak behind it. They keep flowing while the
//   map moves: the canvas takes the map's camera each time the map draws.
// Over 3D terrain both stand on the ground: heights under the view come from the elevation tiles (as wind aloft).
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';
import type { BBox, GridGeometry } from '@whitelark/core';
import { elevationSampler } from './analysisProtocol';
import { groundZoom, windStride } from '../windAloft';
import { ARROW_MAX, BARB_MAX, KNOTS, windAtlas, type WindAtlas } from './windGlyph';
import type { WindStyle } from './wind';

const MISSING = -1e30;
/** Particles: at most this many, one per this many square CSS pixels (as before). */
const MAX_PARTICLES = 8000,
  PX_PER_PARTICLE = 450;
/** A particle dies after this many frames (60 a second); it starts at a random age up to SPAWN_AGE. */
const LIFE = 100,
  SPAWN_AGE = 80;
/** Screen speed: px per frame per m/s; a streak is the last TRAIL frames of movement. */
const PX_PER_MS = 0.12,
  TRAIL = 10;
const GROUND_N = 256;
/** The wind fades in and out over this many ms when it is turned on or off. */
const FADE_MS = 300;

const COMMON = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D u_wind;
uniform ivec2 u_n;
uniform vec4 u_wbox;     // the wind grid: west, east, south, north
uniform vec4 u_box;      // the same box in Mercator: x0, y0, dx, dy (local coordinates 0..1 run over it)
uniform highp sampler2D u_ground;
uniform ivec2 u_gn;
uniform vec4 u_gbox;
uniform bool u_hasGround;
uniform float u_ex;
uniform vec2 u_step;     // local units per frame per m/s (east, north)
const float NONE = -1e29;
const float PI = 3.141592653589793;
float mercY(float lat) { return 0.5 - log(tan(PI / 4.0 + radians(lat) / 2.0)) / (2.0 * PI); }
vec2 lonLat(vec2 l) {
  float my = u_box.y + l.y * u_box.w;
  return vec2(u_wbox.x + l.x * (u_wbox.y - u_wbox.x), degrees(atan(sinh(PI * (1.0 - 2.0 * my)))));
}
bool bad(vec2 w) { return w.x > 1e29; }
// u, v (m/s, east and north) at a node, as wind.ts did on the CPU.
vec2 node(int i, int j) {
  vec2 ds = texelFetch(u_wind, ivec2(i, j), 0).rg;
  if (ds.x < NONE || ds.y < NONE) return vec2(1e30);
  float r = radians(ds.x);
  return -ds.y * vec2(sin(r), cos(r));
}
// Bilinear, as core's sampleField: any corner missing gives missing.
vec2 windAt(vec2 ll) {
  float fx = (ll.x - u_wbox.x) / (u_wbox.y - u_wbox.x) * float(u_n.x - 1);
  float fy = (ll.y - u_wbox.z) / (u_wbox.w - u_wbox.z) * float(u_n.y - 1);
  if (fx < 0.0 || fy < 0.0 || fx > float(u_n.x - 1) || fy > float(u_n.y - 1)) return vec2(1e30);
  int x0 = int(floor(fx)), y0 = int(floor(fy));
  int x1 = min(x0 + 1, u_n.x - 1), y1 = min(y0 + 1, u_n.y - 1);
  float tx = fx - float(x0), ty = fy - float(y0);
  vec2 a = node(x0, y0), b = node(x1, y0), c = node(x0, y1), d = node(x1, y1);
  if (bad(a) || bad(b) || bad(c) || bad(d)) return vec2(1e30);
  return mix(mix(a, b, tx), mix(c, d, tx), ty);
}
// Ground height (m) for 3D, 0 on a flat map; below NONE where it isn't known.
float groundAt(vec2 ll) {
  if (!u_hasGround) return 0.0;
  float fx = (ll.x - u_gbox.x) / (u_gbox.y - u_gbox.x) * float(u_gn.x - 1);
  float fy = (ll.y - u_gbox.z) / (u_gbox.w - u_gbox.z) * float(u_gn.y - 1);
  if (fx < 0.0 || fy < 0.0 || fx > float(u_gn.x - 1) || fy > float(u_gn.y - 1)) return -1e30;
  int x0 = int(floor(fx)), y0 = int(floor(fy));
  int x1 = min(x0 + 1, u_gn.x - 1), y1 = min(y0 + 1, u_gn.y - 1);
  float tx = fx - float(x0), ty = fy - float(y0);
  float a = texelFetch(u_ground, ivec2(x0, y0), 0).r, b = texelFetch(u_ground, ivec2(x1, y0), 0).r;
  float c = texelFetch(u_ground, ivec2(x0, y1), 0).r, d = texelFetch(u_ground, ivec2(x1, y1), 0).r;
  if (a < NONE || b < NONE || c < NONE || d < NONE) return -1e30;
  return mix(mix(a, b, tx), mix(c, d, tx), ty);
}
// Height in Mercator units (as MapLibre's mercatorZfromAltitude).
float mercZ(float alt, float lat) { return alt / (2.0 * PI * 6371008.8 * cos(radians(lat))); }
`;

const UPDATE_VS = `${COMMON}
in vec4 a_state;          // local x, y; age; frames since it started
out vec4 o_state;
uniform vec4 u_spawn;     // where new ones start, local: x0, y0, x1, y1 (empty: none)
uniform float u_dt;
uniform uint u_seed;
uint hash(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float rnd(uint k) { return float(hash(k ^ (u_seed * 0x9e3779b9u))) / 4294967295.0; }
void main() {
  vec4 s = a_state;
  bool dead = s.z > ${LIFE}.0;
  if (!dead) {
    vec2 w = windAt(lonLat(s.xy));
    dead = bad(w);
    if (!dead) {
      s.xy += vec2(w.x * u_step.x, -w.y * u_step.y) * u_dt;
      s.z += u_dt;
      s.w += u_dt;
      dead = s.x < u_spawn.x || s.x > u_spawn.z || s.y < u_spawn.y || s.y > u_spawn.w;
    }
  }
  if (dead) {
    uint id = uint(gl_VertexID) * 3u;
    if (u_spawn.x < u_spawn.z && u_spawn.y < u_spawn.w)
      s = vec4(mix(u_spawn.x, u_spawn.z, rnd(id)), mix(u_spawn.y, u_spawn.w, rnd(id + 1u)), floor(rnd(id + 2u) * ${SPAWN_AGE}.0), 0.0);
    else s = vec4(0.0, 0.0, 1e9, 0.0);
  }
  o_state = s;
}`;
const UPDATE_FS = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(0.0); }`;

const PARTICLE_VS = `${COMMON}
in vec4 a_state;
uniform mat4 u_m;         // local x, y and Mercator z → clip
uniform vec2 u_view;      // CSS px
uniform float u_halfW;
out float v_a;
void main() {
  vec4 s = a_state;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  v_a = 0.0;
  if (s.z > ${LIFE}.0 || s.w < 0.5) return;
  vec2 ll = lonLat(s.xy), w = windAt(ll);
  if (bad(w)) return;
  float g = groundAt(ll);
  if (g < NONE) return;
  vec2 tail = s.xy - vec2(w.x * u_step.x, -w.y * u_step.y) * min(s.w, ${TRAIL}.0);
  float z = mercZ(g * u_ex, ll.y);
  vec4 h = u_m * vec4(s.xy, z, 1.0), t = u_m * vec4(tail, z, 1.0);
  if (h.w <= 0.0 || t.w <= 0.0) return;
  vec2 hs = h.xy / h.w * u_view * 0.5, ts = t.xy / t.w * u_view * 0.5, d = hs - ts;
  float l = length(d);
  vec2 dir = l > 1e-3 ? d / l : vec2(1.0, 0.0), nrm = vec2(-dir.y, dir.x);
  bool head = gl_VertexID >= 2;
  float side = (gl_VertexID == 1 || gl_VertexID == 3) ? 1.0 : -1.0;
  vec2 p = (head ? hs + dir * u_halfW : ts - dir * u_halfW) + nrm * side * u_halfW;
  vec4 base = head ? h : t;
  gl_Position = vec4(p / (u_view * 0.5) * base.w, base.z, base.w);
  v_a = head ? 1.0 : 0.0;
}`;
const PARTICLE_FS = `#version 300 es
precision mediump float;
in float v_a;
uniform vec3 u_color;
out vec4 o;
void main() { o = vec4(u_color * v_a, v_a); }`;

const ARROW_VS = `${COMMON}
in vec2 a_corner;         // -1..1; y up the icon
uniform mat4 u_m;
uniform bool u_barbs;
uniform float u_pxMerc;   // Mercator units per CSS px at the map's centre
uniform int u_stride;     // only every u_stride-th cell each way gets a symbol
uniform float u_sides[${ARROW_MAX + BARB_MAX / 5 + 1}];
uniform vec3 u_atlas;     // columns, cell px, -
uniform vec2 u_atlasSize;
out vec2 v_uv;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  v_uv = vec2(0.0);
  int i = gl_InstanceID % u_n.x, j = gl_InstanceID / u_n.x;
  if (i % u_stride != 0 || j % u_stride != 0) return;
  vec2 ds = texelFetch(u_wind, ivec2(i, j), 0).rg;
  if (ds.x < NONE || ds.y < NONE) return;
  int cell;
  float b;
  if (u_barbs) {
    // Rounded to 5 kt; the staff points where the wind comes from.
    cell = ${ARROW_MAX} + int(min(${BARB_MAX / 5}.0, floor(ds.y * ${KNOTS} / 5.0 + 0.5)));
    b = ds.x;
  } else {
    if (ds.y < 1.0) return; // calm air: no arrow
    cell = int(clamp(floor(ds.y + 0.5), 1.0, ${ARROW_MAX}.0)) - 1;
    b = ds.x + 180.0; // where it blows to
  }
  vec2 ll = vec2(u_wbox.x + float(i) / float(u_n.x - 1) * (u_wbox.y - u_wbox.x),
                 u_wbox.z + float(j) / float(u_n.y - 1) * (u_wbox.w - u_wbox.z));
  float g = groundAt(ll);
  if (g < NONE) return;
  vec2 at = vec2(float(i) / float(u_n.x - 1), (mercY(ll.y) - u_box.y) / u_box.w);
  float r = radians(b), side = u_sides[cell];
  vec2 fwd = vec2(sin(r), -cos(r)), right = vec2(cos(r), sin(r));
  vec2 off = (a_corner.x * right + a_corner.y * fwd) * (side / 4.0) * u_pxMerc; // side/2 at 2×: half the icon, CSS px
  gl_Position = u_m * vec4(at + off / u_box.zw, mercZ(g * u_ex, ll.y), 1.0);
  int cols = int(u_atlas.x);
  vec2 cellAt = vec2(float(cell % cols), float(cell / cols)) * u_atlas.y;
  v_uv = (cellAt + vec2(a_corner.x + 1.0, 1.0 - a_corner.y) * 0.5 * side) / u_atlasSize;
}`;
const ARROW_FS = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_icons;
uniform float u_opacity;
out vec4 o;
void main() { o = texture(u_icons, v_uv) * u_opacity; }`;

function program(gl: WebGL2RenderingContext, vs: string, fs: string, feedback?: string[]) {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  if (feedback) gl.transformFeedbackVaryings(p, feedback, gl.SEPARATE_ATTRIBS);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
  for (let k = 0; k < n; k++) {
    const name = gl.getActiveUniform(p, k)!.name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}
type Prog = ReturnType<typeof program>;

type Wind = { grid: GridGeometry; data: Float32Array; version: number };
type Ground = { box: BBox; data: Float32Array; version: number };

/** The wind and ground textures in one context, uploaded when their version changes. */
class Textures {
  wind?: WebGLTexture;
  ground?: WebGLTexture;
  private versions = [-1, -1];
  constructor(private gl: WebGL2RenderingContext) {}
  private put(k: 0 | 1, version: number, w: number, h: number, data: Float32Array, rg: boolean) {
    const gl = this.gl;
    let t = k ? this.ground : this.wind;
    if (!t) {
      t = gl.createTexture()!;
      if (k) this.ground = t;
      else this.wind = t;
    }
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.versions[k] !== version) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, rg ? gl.RG32F : gl.R32F, w, h, 0, rg ? gl.RG : gl.RED, gl.FLOAT, data);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      this.versions[k] = version;
    }
  }
  /** Bind both (wind on unit 0, ground on 1) and set the uniforms they share. */
  bind(pr: Prog, s: WindGl) {
    const gl = this.gl,
      w = s.wind!,
      g = s.groundFor3d();
    gl.activeTexture(gl.TEXTURE0);
    this.put(0, w.version, w.grid.nx, w.grid.ny, w.data, true);
    gl.activeTexture(gl.TEXTURE1);
    if (g) this.put(1, g.version, GROUND_N, GROUND_N, g.data, false);
    else if (!this.ground) this.put(1, -2, 1, 1, new Float32Array([0]), false);
    else gl.bindTexture(gl.TEXTURE_2D, this.ground);
    const b = w.grid.bbox,
      box = s.box!;
    gl.uniform1i(pr.u.u_wind, 0);
    gl.uniform1i(pr.u.u_ground, 1);
    gl.uniform2i(pr.u.u_n, w.grid.nx, w.grid.ny);
    gl.uniform4f(pr.u.u_wbox, b.west, b.east, b.south, b.north);
    gl.uniform4f(pr.u.u_box, box[0], box[1], box[2], box[3]);
    gl.uniform1i(pr.u.u_hasGround, g ? 1 : 0);
    gl.uniform2i(pr.u.u_gn, GROUND_N, GROUND_N);
    if (g) gl.uniform4f(pr.u.u_gbox, g.box.west, g.box.east, g.box.south, g.box.north);
    gl.uniform1f(pr.u.u_ex, s.map.getTerrain()?.exaggeration ?? 1);
    const k = PX_PER_MS / (512 * 2 ** s.map.getZoom());
    gl.uniform2f(pr.u.u_step, k / box[2], k / box[3]);
  }
}

const mercX = (lon: number) => (lon + 180) / 360;
const mercY = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);

/** The map's matrix for local coordinates: x, y over the wind box (0..1), z in Mercator units. In float64 here. */
function localMatrix(m: ArrayLike<number>, box: [number, number, number, number]) {
  const [x0, y0, dx, dy] = box,
    out = new Float32Array(16);
  for (let r = 0; r < 4; r++) {
    out[r] = m[r] * dx;
    out[4 + r] = m[4 + r] * dy;
    out[8 + r] = m[8 + r];
    out[12 + r] = m[r] * x0 + m[4 + r] * y0 + m[12 + r];
  }
  return out;
}

/** Arrows and barbs: drawn by MapLibre in the layer order. Also hands the map's camera to the particles. */
class ArrowLayer implements CustomLayerInterface {
  readonly type = 'custom';
  readonly renderingMode = '3d';
  private gl?: WebGL2RenderingContext;
  private pr?: Prog;
  private tex?: Textures;
  private atlasTex?: WebGLTexture;
  private atlasVersion = -1;
  private quad?: WebGLVertexArrayObject;
  constructor(
    readonly id: string,
    private s: WindGl,
  ) {}

  onAdd(_m: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.gl = gl as WebGL2RenderingContext;
    this.pr = program(this.gl, ARROW_VS, ARROW_FS);
    this.tex = new Textures(this.gl);
    const g = this.gl;
    this.quad = g.createVertexArray()!;
    g.bindVertexArray(this.quad);
    const buf = g.createBuffer();
    g.bindBuffer(g.ARRAY_BUFFER, buf);
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
    const loc = g.getAttribLocation(this.pr.p, 'a_corner');
    g.enableVertexAttribArray(loc);
    g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
    g.bindVertexArray(null);
  }

  render(_gl: unknown, opts: CustomRenderMethodInput) {
    const s = this.s,
      matrix = opts.defaultProjectionData.mainMatrix as ArrayLike<number>;
    s.camera(matrix);
    const op = s.arrowOpacity();
    if (!s.wind || !s.box || !s.atlas || op <= 0 || s.style === 'particles') return;
    const gl = this.gl!,
      pr = this.pr!;
    gl.useProgram(pr.p);
    this.tex!.bind(pr, s);
    gl.activeTexture(gl.TEXTURE2);
    if (!this.atlasTex) this.atlasTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    const a = s.atlas;
    if (this.atlasVersion !== a.version) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, a.atlas.image);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.atlasVersion = a.version;
    }
    gl.uniform1i(pr.u.u_icons, 2);
    gl.uniform1fv(pr.u.u_sides, a.atlas.sides);
    gl.uniform3f(pr.u.u_atlas, a.atlas.cols, a.atlas.cell, 0);
    gl.uniform2f(pr.u.u_atlasSize, a.atlas.image.width, a.atlas.image.height);
    gl.uniform1i(pr.u.u_barbs, s.style === 'barbs' ? 1 : 0);
    gl.uniform1f(pr.u.u_pxMerc, 1 / (512 * 2 ** s.map.getZoom()));
    gl.uniform1i(pr.u.u_stride, windStride(s.wind.grid, s.map.getZoom()));
    gl.uniform1f(pr.u.u_opacity, op);
    gl.uniformMatrix4fv(pr.u.u_m, false, localMatrix(matrix, s.box));
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.quad!);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, s.wind.grid.nx * s.wind.grid.ny);
    gl.bindVertexArray(null);
  }
}

/** Particles on their own canvas over the map. */
class Particles {
  readonly canvas = document.createElement('canvas');
  private gl: WebGL2RenderingContext;
  private upd: Prog;
  private draw: Prog;
  private tex: Textures;
  private bufs: WebGLBuffer[] = [];
  private updVao: WebGLVertexArrayObject[] = [];
  private drawVao: WebGLVertexArrayObject[] = [];
  private tf: WebGLTransformFeedback;
  private cur = 0;
  private seed = 1;
  private last = 0;
  private raf = 0;
  /** The last frame drawn, so the map's draw and the loop don't both draw one frame. */
  private drawnAt = 0;

  constructor(private s: WindGl) {
    Object.assign(this.canvas.style, {
      position: 'absolute',
      inset: '0',
      pointerEvents: 'none',
      transition: 'opacity 0.9s',
    });
    this.canvas.className = 'wind-particles';
    const gl = this.canvas.getContext('webgl2', { antialias: true, depth: false, premultipliedAlpha: true });
    if (!gl) throw new Error('WebGL2 is required');
    this.gl = gl;
    this.upd = program(gl, UPDATE_VS, UPDATE_FS, ['o_state']);
    this.draw = program(gl, PARTICLE_VS, PARTICLE_FS);
    this.tex = new Textures(gl);
    this.tf = gl.createTransformFeedback()!;
    const init = new Float32Array(MAX_PARTICLES * 4);
    for (let k = 0; k < MAX_PARTICLES; k++) init[k * 4 + 2] = 1e9; // dead: they start where the view is
    const upLoc = gl.getAttribLocation(this.upd.p, 'a_state'),
      drLoc = gl.getAttribLocation(this.draw.p, 'a_state');
    for (let k = 0; k < 2; k++) {
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, init, gl.DYNAMIC_COPY);
      this.bufs.push(b);
      const u = gl.createVertexArray()!;
      gl.bindVertexArray(u);
      gl.enableVertexAttribArray(upLoc);
      gl.vertexAttribPointer(upLoc, 4, gl.FLOAT, false, 0, 0);
      this.updVao.push(u);
      const d = gl.createVertexArray()!;
      gl.bindVertexArray(d);
      gl.enableVertexAttribArray(drLoc);
      gl.vertexAttribPointer(drLoc, 4, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(drLoc, 1);
      this.drawVao.push(d);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    s.map.getCanvasContainer().after(this.canvas);
    this.resize();
  }

  resize = () => {
    const r = this.s.map.getContainer().getBoundingClientRect(),
      dpr = devicePixelRatio || 1;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
  };

  set running(on: boolean) {
    this.canvas.style.display = on ? '' : 'none';
    if (on && !this.raf) {
      const tick = () => {
        this.raf = requestAnimationFrame(tick);
        if (performance.now() - this.drawnAt > 8) this.frame();
      };
      this.raf = requestAnimationFrame(tick);
    } else if (!on && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.last = 0;
    }
  }

  /** Move the particles by the time since the last frame and draw them with the map's current camera. */
  frame() {
    const s = this.s,
      gl = this.gl;
    this.drawnAt = performance.now();
    if (!this.raf || !s.wind || !s.box || !s.matrix) return;
    const now = performance.now(),
      dt = this.last ? Math.min(3, Math.max(0.1, (now - this.last) / (1000 / 60))) : 1;
    this.last = now;
    const { width, height } = s.map.getContainer().getBoundingClientRect();
    const n = Math.min(MAX_PARTICLES, Math.round((width * height) / PX_PER_PARTICLE));
    const spawn = s.spawnBox();

    // Move: the current buffer in, the other out.
    const u = this.upd;
    gl.useProgram(u.p);
    this.tex.bind(u, s);
    gl.uniform4f(u.u.u_spawn, spawn[0], spawn[1], spawn[2], spawn[3]);
    gl.uniform1f(u.u.u_dt, dt);
    gl.uniform1ui(u.u.u_seed, this.seed++);
    gl.bindVertexArray(this.updVao[this.cur]);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[this.cur]);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.tf);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.bufs[1 - this.cur]);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, n);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    this.cur = 1 - this.cur;

    // Draw: a streak per particle.
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const d = this.draw;
    gl.useProgram(d.p);
    this.tex.bind(d, s);
    gl.uniformMatrix4fv(d.u.u_m, false, localMatrix(s.matrix, s.box));
    gl.uniform2f(d.u.u_view, width, height);
    gl.uniform1f(d.u.u_halfW, 0.7);
    gl.uniform3fv(d.u.u_color, s.inkRgb);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.drawVao[this.cur]);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.bindVertexArray(null);
  }

  remove() {
    this.running = false;
    this.canvas.remove();
  }
}

/** The ground wind on the graphics card: arrows, barbs or particles. One per map. */
export class WindGl {
  wind?: Wind;
  /** The wind box in Mercator: x0, y0, dx, dy. */
  box?: [number, number, number, number];
  matrix?: ArrayLike<number>;
  atlas?: { atlas: WindAtlas; version: number };
  style: WindStyle = 'arrows';
  on = false;
  inkRgb: [number, number, number] = [0, 0, 0];
  private ink = '';
  private ground?: Ground;
  private groundKey = '';
  private groundAbort?: AbortController;
  private particles: Particles;
  private fade = { from: 0, to: 0, t0: 0, ms: FADE_MS };
  private stopTimer = 0;

  constructor(
    readonly map: MlMap,
    layerId: string,
    beforeId?: string,
  ) {
    map.addLayer(new ArrowLayer(layerId, this), beforeId);
    this.particles = new Particles(this);
    map.on('resize', this.particles.resize);
    map.on('moveend', this.loadGround);
    map.on('terrain', this.loadGround);
  }

  /** dir: where the wind comes from (degrees); spd: m/s. */
  setField(grid: GridGeometry, dir: ArrayLike<number | null>, spd: ArrayLike<number | null>) {
    const n = grid.nx * grid.ny,
      data = new Float32Array(2 * n);
    for (let k = 0; k < n; k++) {
      const d = dir[k],
        v = spd[k];
      const ok = d != null && v != null && !Number.isNaN(d) && !Number.isNaN(v);
      data[2 * k] = ok ? d : MISSING;
      data[2 * k + 1] = ok ? v : MISSING;
    }
    const b = grid.bbox;
    this.box = [mercX(b.west), mercY(b.north), mercX(b.east) - mercX(b.west), mercY(b.south) - mercY(b.north)];
    this.wind = { grid, data, version: (this.wind?.version ?? 0) + 1 };
    this.loadGround();
    this.map.triggerRepaint();
  }

  /** What to show: style and whether the wind direction is on at all; the ink; the opacity (lower under wind aloft). */
  show(on: boolean, style: WindStyle, ink: string, opacity: number) {
    if (ink !== this.ink) {
      this.ink = ink;
      const h = ink.replace('#', ''),
        c = (i: number) => parseInt(h.length === 3 ? h[i] + h[i] : h.slice(2 * i, 2 * i + 2), 16) / 255;
      this.inkRgb = [c(0), c(1), c(2)];
      this.atlas = { atlas: windAtlas(ink), version: (this.atlas?.version ?? 0) + 1 };
    }
    // Turned on or off, the wind fades in or out (FADE_MS); stepping back under wind aloft eases slower (0.9 s).
    const target = on ? opacity : 0,
      toggled = on !== this.on,
      ms = toggled ? FADE_MS : 900;
    const now = performance.now(),
      cur = this.arrowOpacity();
    if (target !== this.fade.to) this.fade = { from: cur, to: target, t0: now, ms };
    const changed = toggled || style !== this.style;
    this.on = on;
    this.style = style;
    const pc = this.particles.canvas.style,
      run = on && style === 'particles' && !!this.wind;
    clearTimeout(this.stopTimer);
    if (run && pc.display === 'none') {
      // Shown hidden first, so the fade in runs.
      pc.transition = 'none';
      pc.opacity = '0';
      this.particles.running = true;
      void this.particles.canvas.offsetWidth;
    }
    pc.transition = `opacity ${ms / 1000}s`;
    pc.opacity = String(target);
    if (run) this.particles.running = true;
    // Turned off: the particles keep flowing while they fade; another style takes over at once.
    else if (!on) this.stopTimer = window.setTimeout(() => (this.particles.running = false), FADE_MS);
    else this.particles.running = false;
    if (changed) this.map.triggerRepaint();
  }

  /** The arrows' opacity now: eases to a new value (see show). */
  arrowOpacity() {
    const { from, to, t0, ms } = this.fade,
      t = Math.min(1, (performance.now() - t0) / ms);
    if (t < 1) this.map.triggerRepaint();
    return from + (to - from) * t;
  }

  /** Called as the map draws: the camera for the particles, which draw at once so they stay with the map. */
  camera(matrix: ArrayLike<number>) {
    this.matrix = matrix;
    this.particles.frame();
  }

  /** The ground heights, only over 3D terrain. */
  groundFor3d() {
    return this.map.getTerrain() ? this.ground : undefined;
  }

  /** Where new particles start: the view, clipped to the wind box and (over 3D terrain) to the loaded ground. Local. */
  spawnBox(): [number, number, number, number] {
    const b = this.map.getBounds(),
      w = this.wind!.grid.bbox,
      g = this.groundFor3d()?.box;
    const west = Math.max(b.getWest(), w.west, g?.west ?? -180),
      east = Math.min(b.getEast(), w.east, g?.east ?? 180);
    const south = Math.max(b.getSouth(), w.south, g?.south ?? -90),
      north = Math.min(b.getNorth(), w.north, g?.north ?? 90);
    if (this.map.getTerrain() && !g) return [0, 0, 0, 0];
    const [x0, y0, dx, dy] = this.box!;
    return [(mercX(west) - x0) / dx, (mercY(north) - y0) / dy, (mercX(east) - x0) / dx, (mercY(south) - y0) / dy];
  }

  /** Ground heights under the view, for 3D: with a margin, snapped to half degrees so small pans load nothing. */
  private loadGround = () => {
    const w = this.wind?.grid.bbox;
    if (!w || !this.map.getTerrain()) return;
    const v = this.map.getBounds(),
      snap = (x: number, up: boolean) => (up ? Math.ceil(x * 2) : Math.floor(x * 2)) / 2;
    const box = {
      west: Math.max(w.west, snap(v.getWest() - 0.25, false)),
      east: Math.min(w.east, snap(v.getEast() + 0.25, true)),
      south: Math.max(w.south, snap(v.getSouth() - 0.15, false)),
      north: Math.min(w.north, snap(v.getNorth() + 0.15, true)),
    };
    if (box.west >= box.east || box.south >= box.north) return;
    const key = `${box.west},${box.south},${box.east},${box.north}`;
    if (key === this.groundKey) return;
    this.groundKey = key;
    this.groundAbort?.abort();
    const ac = (this.groundAbort = new AbortController());
    elevationSampler(groundZoom(box), box.west, box.south, box.east, box.north, ac.signal)
      .then((g) => {
        if (ac.signal.aborted) return;
        const data = new Float32Array(GROUND_N * GROUND_N);
        for (let j = 0; j < GROUND_N; j++) {
          const lat = box.south + (j / (GROUND_N - 1)) * (box.north - box.south);
          for (let i = 0; i < GROUND_N; i++) {
            const h = g.at(lat, box.west + (i / (GROUND_N - 1)) * (box.east - box.west));
            data[j * GROUND_N + i] = Number.isFinite(h) ? h : MISSING;
          }
        }
        this.ground = { box, data, version: (this.ground?.version ?? 0) + 1 };
        this.map.triggerRepaint();
      })
      .catch(() => {
        if (this.groundKey === key) this.groundKey = '';
      });
  };

  remove() {
    clearTimeout(this.stopTimer);
    this.groundAbort?.abort();
    this.map.off('resize', this.particles.resize);
    this.map.off('moveend', this.loadGround);
    this.map.off('terrain', this.loadGround);
    this.particles.remove();
  }
}
