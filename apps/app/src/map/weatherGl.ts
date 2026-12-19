// Weather colours on the graphics card (docs/PLAN-performance.md, step 3). The same picture as the CPU path
// (fieldPixels in MapView.tsx, kept to check against): per pixel, the grid sampled bicubically (bilinear where a node is missing), coloured
// through the layer's absolute scale, and for rain and snow together, the one bringing more water. The grid goes up
// as a texture of numbers (32-bit floats, read with texelFetch, which every WebGL2 device has); a time step uploads
// one grid (a few hundred KB) and draws, instead of 1–4 million bicubic samples and a PNG on the CPU.
//
// It draws into a canvas that MapLibre shows as a canvas source, draped on the 3D terrain like the image was.
import type { GridGeometry, Scale } from '@whitelark/core';

const MAX_STOPS = 16;
/** Missing cells: NaN is not reliable in shaders. */
const MISSING = -1e30;

const VERT = `#version 300 es
in vec2 pos;
void main() { gl_Position = vec4(pos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D va;
uniform highp sampler2D vb;
uniform ivec2 n;          // nx, ny
uniform vec4 box;         // west, east, south, north
uniform vec2 merc;        // Mercator y of north and south
uniform vec2 size;        // picture width, height
uniform bool hasB;
uniform float waterA, waterB;
uniform float svA[${MAX_STOPS}]; uniform vec4 scA[${MAX_STOPS}]; uniform int cntA; uniform bool classesA;
uniform float svB[${MAX_STOPS}]; uniform vec4 scB[${MAX_STOPS}]; uniform int cntB; uniform bool classesB;
out vec4 color;

const float NONE = -1e29;
bool miss(float v) { return v < NONE; }
float q(sampler2D t, int x, int y) { return texelFetch(t, ivec2(x, y), 0).r; }

// As core's sampleField: any of the four corners missing gives missing (NaN on the CPU).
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

// As core's sampleFieldCubic.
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

void main() {
  // The CPU's pixel (px, py), py from the top.
  float px = floor(gl_FragCoord.x), py = size.y - 1.0 - floor(gl_FragCoord.y);
  float y = merc.x - ((py + 0.5) / size.y) * (merc.x - merc.y);
  float lat = 114.59155902616465 * atan(exp(y)) - 90.0;
  float lon = box.x + ((px + 0.5) / size.x) * (box.y - box.x);
  float fx = ((lon - box.x) / (box.y - box.x)) * float(n.x - 1);
  float fy = ((lat - box.z) / (box.w - box.z)) * float(n.y - 1);
  if (fx < 0.0 || fy < 0.0 || fx > float(n.x - 1) || fy > float(n.y - 1)) { color = vec4(0.0); return; }
  float a = cubic(va, fx, fy);
  bool useB = false;
  float b = -1e30;
  if (hasB) {
    b = cubic(vb, fx, fy);
    // Both in water: the one that brings more shows (a missing first counts as none; a missing second never wins).
    useB = !miss(b) && b * waterB > (miss(a) ? 0.0 : a * waterA);
  }
  vec4 c = useB ? scaleColor(b, svB, scB, cntB, classesB) : scaleColor(a, svA, scA, cntA, classesA);
  color = c / 255.0;
}`;

export type WeatherPicture = {
  grid: GridGeometry;
  values: ArrayLike<number | null>;
  scale: Scale;
  second?: { values: ArrayLike<number | null>; scale: Scale; water: number; firstWater: number };
};

/** The picture's size for a grid: 8 pixels a cell, at most 1024 a side (as the CPU path). */
export const pictureSize = (g: GridGeometry) => ({
  w: Math.min(1024, (g.nx - 1) * 8),
  h: Math.min(1024, (g.ny - 1) * 8),
});

const hexRgba = (hex: string) => {
  const h = hex.replace('#', ''),
    c = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return [c(0), c(2), c(4), h.length >= 8 ? c(6) : 255];
};

export class WeatherGl {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tex: [WebGLTexture, WebGLTexture];
  private loaded: [unknown, unknown] = [undefined, undefined];
  private u: Record<string, WebGLUniformLocation | null> = {};

  static create(canvas: HTMLCanvasElement): WeatherGl {
    // Straight (not premultiplied) colours, kept between frames: MapLibre reads the canvas when it uploads it.
    const gl = canvas.getContext('webgl2', {
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      antialias: false,
      depth: false,
    });
    if (!gl) throw new Error('WebGL2 is required');
    return new WeatherGl(canvas, gl);
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    this.prog = p;
    gl.useProgram(p);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // one triangle over all
    const loc = gl.getAttribLocation(p, 'pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const name of [
      'va',
      'vb',
      'n',
      'box',
      'merc',
      'size',
      'hasB',
      'waterA',
      'waterB',
      'svA',
      'scA',
      'cntA',
      'classesA',
      'svB',
      'scB',
      'cntB',
      'classesB',
    ])
      this.u[name] = gl.getUniformLocation(p, name);
    const tex = () => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return t;
    };
    this.tex = [tex(), tex()];
    gl.uniform1i(this.u.va, 0);
    gl.uniform1i(this.u.vb, 1);
  }

  private upload(i: 0 | 1, g: GridGeometry, values: ArrayLike<number | null>) {
    if (this.loaded[i] === values) return;
    const gl = this.gl,
      data = new Float32Array(g.nx * g.ny);
    for (let k = 0; k < data.length; k++) {
      const v = values[k];
      data[k] = v == null || Number.isNaN(v) ? MISSING : v;
    }
    gl.activeTexture(i ? gl.TEXTURE1 : gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[i]);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, g.nx, g.ny, 0, gl.RED, gl.FLOAT, data);
    this.loaded[i] = values;
  }

  private scale(suffix: 'A' | 'B', s: Scale) {
    const gl = this.gl,
      stops = s.stops.slice(0, MAX_STOPS);
    const sv = new Float32Array(MAX_STOPS),
      sc = new Float32Array(MAX_STOPS * 4);
    stops.forEach(([v, c], k) => {
      sv[k] = v;
      sc.set(hexRgba(c), 4 * k);
    });
    gl.uniform1fv(this.u[`sv${suffix}`], sv);
    gl.uniform4fv(this.u[`sc${suffix}`], sc);
    gl.uniform1i(this.u[`cnt${suffix}`], stops.length);
    gl.uniform1i(this.u[`classes${suffix}`], s.mode === 'classes' ? 1 : 0);
  }

  /** Draw the picture into the canvas (resized to the grid's picture size). */
  draw(p: WeatherPicture) {
    const gl = this.gl,
      g = p.grid,
      { w, h } = pictureSize(g);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.prog);
    this.upload(0, g, p.values);
    if (p.second) this.upload(1, g, p.second.values);
    const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    gl.uniform2i(this.u.n, g.nx, g.ny);
    gl.uniform4f(this.u.box, g.bbox.west, g.bbox.east, g.bbox.south, g.bbox.north);
    gl.uniform2f(this.u.merc, mercY(g.bbox.north), mercY(g.bbox.south));
    gl.uniform2f(this.u.size, w, h);
    this.scale('A', p.scale);
    gl.uniform1i(this.u.hasB, p.second ? 1 : 0);
    if (p.second) {
      this.scale('B', p.second.scale);
      gl.uniform1f(this.u.waterA, p.second.firstWater);
      gl.uniform1f(this.u.waterB, p.second.water);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** The canvas's pixels, top row first (for comparing with the CPU). */
  read(): Uint8ClampedArray {
    const gl = this.gl,
      w = this.canvas.width,
      h = this.canvas.height;
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const out = new Uint8ClampedArray(px.length);
    for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    return out;
  }
}
