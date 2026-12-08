// Sun exposure on the GPU (WebGPU compute). Same model as the CPU path in analysisProtocol.ts, at full resolution:
// per pixel, slope and aspect (Horn, from the tile's own elevation), whether it faces the sun, a ray marched towards
// the sun over coarser elevation (cast shadows), dimmed by cloud, coloured through the band × contrast table.
//
// Elevation tiles live on the GPU in a texture array (an atlas of 256×256 layers), uploaded once and reused by every
// tile that needs them; a tile's render only uploads its few parameters. Returns null where WebGPU is missing, and
// the caller falls back to the CPU.

import { SUN_BANDS, SUN_CONTRAST_STEPS } from '@snowy/core';

const SIZE = 256;
// WebGPU flag values (fixed by the spec; TypeScript's DOM types have the interfaces but not these constants).
const BUF = { MAP_READ: 0x1, COPY_SRC: 0x4, COPY_DST: 0x8, UNIFORM: 0x40, STORAGE: 0x80 } as const;
const TEX = { COPY_DST: 0x2, TEXTURE_BINDING: 0x4 } as const;
const COMPUTE = 0x4, MAP_READ = 0x1;
const LAYERS = 160; // 160 × 256 KB = 40 MB of elevation on the GPU

const B = SUN_BANDS;
const num = (n: number) => n.toFixed(4);
const BANDS = /* wgsl */ `
const AWAY0 = ${num(B.away[0])}; const AWAY1 = ${num(B.away[1])};
const SHADOW0 = ${num(B.shadow[0])}; const SHADOW1 = ${num(B.shadow[1])};
const STEPS = ${SUN_CONTRAST_STEPS}u;
const LIT0 = ${num(B.lit[0])}; const LIT1 = ${num(B.lit[1])};
`;
const SHADER = /* wgsl */ `${BANDS}
struct P {
  tile: i32, x0: i32, y0: i32, nx: i32, ny: i32, hasCloud: i32, _a: i32, _b: i32,
  gx0: f32, gy0: f32, f: f32, pixM: f32, tanA: f32, maxDist: f32, maxElev: f32, step0: f32,
  dx: f32, dy: f32, cz: f32, sz: f32, ca: f32, sa: f32, full: f32, _c: f32,
};
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var dem: texture_2d_array<f32>;
@group(0) @binding(2) var<storage, read> slots: array<i32>;
@group(0) @binding(3) var<storage, read> lut: array<u32>;
@group(0) @binding(4) var<storage, read> cloud: array<f32>;
@group(0) @binding(5) var<storage, read_write> outp: array<u32>;

const PI = 3.141592653589793;

// The tile's own elevation, clamped at its edges (as the CPU's Horn does).
fn el(x: i32, y: i32) -> f32 {
  return textureLoad(dem, vec2<i32>(clamp(x, 0, 255), clamp(y, 0, 255)), p.tile, 0).r;
}

// Elevation at a global pixel of the coarser horizon zoom; very low where there is no tile (never shades).
fn horizon(gx: f32, gy: f32) -> f32 {
  let ix = i32(floor(gx));
  let iy = i32(floor(gy));
  let tx = (ix >> 8u) - p.x0;
  let ty = (iy >> 8u) - p.y0;
  if (tx < 0 || ty < 0 || tx >= p.nx || ty >= p.ny) { return -1e9; }
  let s = slots[ty * p.nx + tx];
  if (s < 0) { return -1e9; }
  return textureLoad(dem, vec2<i32>(ix & 255, iy & 255), s, 0).r;
}

// Cloud factor (1 − cover), sampled every 16 pixels (17 × 17), blended between.
fn cloudAt(x: i32, y: i32) -> f32 {
  let fx = (f32(x) + 0.5) / 16.0;
  let fy = (f32(y) + 0.5) / 16.0;
  let i = min(i32(floor(fx)), 15);
  let j = min(i32(floor(fy)), 15);
  let tx = fx - f32(i);
  let ty = fy - f32(j);
  let a = cloud[j * 17 + i];
  let b = cloud[j * 17 + i + 1];
  let c = cloud[(j + 1) * 17 + i];
  let d = cloud[(j + 1) * 17 + i + 1];
  return mix(mix(a, b, tx), mix(c, d, tx), ty);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let x = i32(id.x);
  let y = i32(id.y);
  if (x > 255 || y > 255) { return; }
  let a = el(x - 1, y - 1); let b = el(x, y - 1); let c = el(x + 1, y - 1);
  let d = el(x - 1, y);                          let f = el(x + 1, y);
  let g = el(x - 1, y + 1); let h = el(x, y + 1); let i = el(x + 1, y + 1);
  let dzdx = (c + 2.0 * f + i - (a + 2.0 * d + g)) / (8.0 * p.pixM);  // + east
  let dzdy = (g + 2.0 * h + i - (a + 2.0 * b + c)) / (8.0 * p.pixM);  // + south
  let sl = atan(length(vec2<f32>(dzdx, dzdy)));
  let asp = atan2(dzdx, -dzdy) + PI;                                  // the way the slope faces, 0 = north
  let inc = p.cz * cos(sl) + p.sz * sin(sl) * (p.ca * cos(asp) + p.sa * sin(asp));
  // Bands as in sunValue (core/sun.ts): facing away, a ridge's shadow, lit. Cloud picks the contrast row.
  var v = AWAY1 + (AWAY1 - AWAY0) * max(-1.0, inc);
  if (inc > 0.0) {
    let z0 = el(x, y);
    let gx = p.gx0 + (f32(x) + 0.5) * p.f;
    let gy = p.gy0 + (f32(y) + 0.5) * p.f;
    var lit = true;
    var dist = p.step0;
    loop {
      if (dist > p.maxDist) { break; }
      let ray = z0 + dist * p.tanA + 2.0;
      if (ray > p.maxElev) { break; }
      if (horizon(gx + p.dx * dist, gy + p.dy * dist) > ray) { lit = false; break; }
      dist += p.step0 * (1.0 + dist / 2500.0);
    }
    let q = min(1.0, inc / p.full);
    if (lit) {
      v = LIT0 + (LIT1 - LIT0) * q;
    } else {
      v = SHADOW0 + (SHADOW1 - SHADOW0) * q;
    }
  }
  var contrast = 1.0;
  if (p.hasCloud == 1) { contrast = cloudAt(x, y); }
  let row = u32(round(clamp(contrast, 0.0, 1.0) * f32(STEPS - 1u)));
  outp[y * 256 + x] = lut[row * 256u + u32(round(clamp(v, 0.0, 1.0) * 255.0))];
}
`;

export type GpuSunInput = {
  /** The tile's own elevation (zoom z) and its cache key. */
  tile: { key: string; elev: Float32Array };
  /** Horizon elevation tiles (zoom zh), nx × ny from (x0, y0), with keys; undefined where missing. */
  horizon: { x0: number; y0: number; nx: number; ny: number; keys: string[]; tiles: (Float32Array | undefined)[]; max: number };
  /** The tile's top-left corner in global pixels at zh, and zh pixels per tile pixel. */
  gx0: number; gy0: number; f: number;
  /** Metres per pixel of the tile (for slope). */
  pixM: number;
  tanA: number; maxDist: number; step0: number;
  /** Ray step per metre, in zh pixels. */
  dx: number; dy: number;
  sun: { altitude: number; azimuth: number };
  full: number;
  lut: Uint32Array<ArrayBuffer>;
  /** 17 × 17 contrasts left by cloud (sunContrast) at every 16th pixel, or none. */
  cloud?: Float32Array<ArrayBuffer>;
};

export class GpuSun {
  private atlas: GPUTexture;
  private slots = new Map<string, number>(); // key → layer, oldest first
  private free: number[] = Array.from({ length: LAYERS }, (_, i) => i);
  private pipeline: GPUComputePipeline;
  private layout: GPUBindGroupLayout;

  constructor(private device: GPUDevice) {
    this.atlas = device.createTexture({
      size: [SIZE, SIZE, LAYERS], format: 'r32float', dimension: '2d',
      usage: TEX.TEXTURE_BINDING | TEX.COPY_DST,
    });
    this.layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: COMPUTE, texture: { sampleType: 'unfilterable-float', viewDimension: '2d-array' } },
        { binding: 2, visibility: COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 5, visibility: COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    this.pipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
      compute: { module: device.createShaderModule({ code: SHADER }), entryPoint: 'main' },
    });
  }

  /** The atlas layer holding an elevation tile, uploading it if needed. `keep`: layers this render uses. */
  private layer(key: string, elev: Float32Array, keep: Set<number>): number {
    let l = this.slots.get(key);
    if (l !== undefined) {
      this.slots.delete(key); // most recently used last
      this.slots.set(key, l);
      return l;
    }
    l = this.free.pop();
    if (l === undefined) {
      for (const [k, v] of this.slots) {
        if (keep.has(v)) continue;
        this.slots.delete(k);
        l = v;
        break;
      }
    }
    if (l === undefined) throw new Error('GPU elevation atlas full');
    this.device.queue.writeTexture({ texture: this.atlas, origin: [0, 0, l] }, elev, { bytesPerRow: SIZE * 4 }, [SIZE, SIZE, 1]);
    this.slots.set(key, l);
    return l;
  }

  /** Forget every elevation tile (the elevation source changed: online ↔ offline pack). */
  clear() {
    this.free = Array.from({ length: LAYERS }, (_, i) => i);
    this.slots.clear();
  }

  async render(inp: GpuSunInput): Promise<Uint8ClampedArray<ArrayBuffer>> {
    const d = this.device, keep = new Set<number>();
    const tileLayer = this.layer(inp.tile.key, inp.tile.elev, keep);
    keep.add(tileLayer);
    const h = inp.horizon;
    const slots = new Int32Array(Math.max(1, h.nx * h.ny));
    h.tiles.forEach((t, i) => {
      slots[i] = t ? this.layer(h.keys[i], t, keep) : -1;
      if (slots[i] >= 0) keep.add(slots[i]);
    });

    const u = new ArrayBuffer(96), ui = new Int32Array(u, 0, 8), uf = new Float32Array(u, 32, 16);
    ui.set([tileLayer, h.x0, h.y0, h.nx, h.ny, inp.cloud ? 1 : 0, 0, 0]);
    const R = Math.PI / 180;
    uf.set([inp.gx0, inp.gy0, inp.f, inp.pixM, inp.tanA, inp.maxDist, h.max, inp.step0, inp.dx, inp.dy,
      Math.sin(inp.sun.altitude * R), Math.cos(inp.sun.altitude * R), Math.cos(inp.sun.azimuth * R), Math.sin(inp.sun.azimuth * R), inp.full, 0]);

    const buf = (data: ArrayBufferView<ArrayBuffer>, usage: number) => {
      const b = d.createBuffer({ size: Math.max(16, data.byteLength), usage: usage | BUF.COPY_DST });
      d.queue.writeBuffer(b, 0, data);
      return b;
    };
    const uniform = buf(new Uint8Array(u), BUF.UNIFORM);
    const slotBuf = buf(slots, BUF.STORAGE);
    const lutBuf = buf(inp.lut, BUF.STORAGE);
    const cloudBuf = buf(inp.cloud ?? new Float32Array(17 * 17).fill(1), BUF.STORAGE);
    const out = d.createBuffer({ size: SIZE * SIZE * 4, usage: BUF.STORAGE | BUF.COPY_SRC });
    const read = d.createBuffer({ size: SIZE * SIZE * 4, usage: BUF.MAP_READ | BUF.COPY_DST });

    const bind = d.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: uniform } },
        { binding: 1, resource: this.atlas.createView({ dimension: '2d-array' }) },
        { binding: 2, resource: { buffer: slotBuf } },
        { binding: 3, resource: { buffer: lutBuf } },
        { binding: 4, resource: { buffer: cloudBuf } },
        { binding: 5, resource: { buffer: out } },
      ],
    });
    const enc = d.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, bind);
    pass.dispatchWorkgroups(SIZE / 16, SIZE / 16);
    pass.end();
    enc.copyBufferToBuffer(out, 0, read, 0, SIZE * SIZE * 4);
    d.queue.submit([enc.finish()]);

    await read.mapAsync(MAP_READ);
    const rgba = new Uint8ClampedArray(read.getMappedRange().slice(0));
    read.unmap();
    for (const b of [uniform, slotBuf, lutBuf, cloudBuf, out, read]) b.destroy();
    return rgba;
  }
}

let engine: Promise<GpuSun | null> | undefined;

/** The shared GPU engine, or null without WebGPU (or if it fails to start). */
export function gpuSun(): Promise<GpuSun | null> {
  engine ??= (async () => {
    try {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) return null;
      const device = await adapter.requestDevice();
      device.lost.then(() => { engine = undefined; }); // a lost device: start again on the next tile
      return new GpuSun(device);
    } catch {
      return null;
    }
  })();
  return engine;
}
