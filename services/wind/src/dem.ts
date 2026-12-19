// Elevation for the wind service: Terrarium PNG tiles (the same source as the app's online terrain), decoded with
// Node's zlib, kept in memory and on disk, sampled bilinearly at any point.
import { inflateSync } from 'node:zlib';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { USER_AGENT } from '@whitelark/adapters';

const URL_T = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const SIZE = 256;
const CACHE_DIR = join(import.meta.dirname, '..', '.cache', 'dem');

/** Decode an 8-bit RGB or RGBA PNG (no interlace) to elevation: R·256 + G + B/256 − 32768. */
export function decodeTerrarium(png: Buffer): Float32Array {
  let p = 8,
    width = 0,
    height = 0,
    channels = 3;
  const idat: Buffer[] = [];
  while (p < png.length) {
    const len = png.readUInt32BE(p),
      type = png.toString('ascii', p + 4, p + 8),
      data = png.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error('unsupported PNG');
      channels = data[9] === 6 ? 4 : data[9] === 2 ? 3 : 0;
      if (!channels) throw new Error('unsupported PNG colour type');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)),
    stride = width * channels;
  const px = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)],
      src = y * (stride + 1) + 1,
      dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[dst + x - channels] : 0,
        b = y > 0 ? px[dst - stride + x] : 0;
      const c = x >= channels && y > 0 ? px[dst - stride + x - channels] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const q = a + b - c,
          pa = Math.abs(q - a),
          pb = Math.abs(q - b),
          pc = Math.abs(q - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[dst + x] = v & 255;
    }
  }
  const out = new Float32Array(width * height);
  for (let k = 0; k < out.length; k++)
    out[k] = px[k * channels] * 256 + px[k * channels + 1] + px[k * channels + 2] / 256 - 32768;
  return out;
}

const tiles = new Map<string, Promise<Float32Array>>();

function tile(z: number, x: number, y: number): Promise<Float32Array> {
  const key = `${z}/${x}/${y}`;
  let t = tiles.get(key);
  if (!t) {
    t = (async () => {
      const file = join(CACHE_DIR, `${z}-${x}-${y}.png`);
      let png = await readFile(file).catch(() => undefined);
      if (!png) {
        const res = await fetch(URL_T.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`), {
          headers: { 'User-Agent': USER_AGENT },
        });
        if (!res.ok) throw new Error(`DEM ${res.status} for ${key}`);
        png = Buffer.from(await res.arrayBuffer());
        await mkdir(CACHE_DIR, { recursive: true });
        await writeFile(file, png);
      }
      return decodeTerrarium(png);
    })();
    t.catch(() => tiles.delete(key));
    tiles.set(key, t);
    if (tiles.size > 300) tiles.delete(tiles.keys().next().value!);
  }
  return t;
}

/** Elevation anywhere in a box (bilinear between pixels of zoom z); NaN outside. */
export async function elevationSampler(z: number, west: number, south: number, east: number, north: number) {
  const n = 2 ** z;
  const tx = (lon: number) => ((lon + 180) / 360) * n;
  const ty = (lat: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  const x0 = Math.floor(tx(west)),
    x1 = Math.floor(tx(east)),
    y0 = Math.floor(ty(north)),
    y1 = Math.floor(ty(south));
  const nx = x1 - x0 + 1,
    ny = y1 - y0 + 1;
  if (nx * ny > 64) throw new Error('box too large for the elevation');
  const ts = await Promise.all(
    Array.from({ length: nx * ny }, (_, i) => tile(z, x0 + (i % nx), y0 + Math.floor(i / nx))),
  );
  const px = (gx: number, gy: number) => {
    const ix = Math.floor(gx),
      iy = Math.floor(gy),
      t = ts[((iy >> 8) - y0) * nx + ((ix >> 8) - x0)];
    return t ? t[(iy & 255) * SIZE + (ix & 255)] : NaN;
  };
  return (lat: number, lon: number) => {
    const gx = tx(lon) * SIZE - 0.5,
      gy = ty(lat) * SIZE - 0.5;
    const ix = Math.floor(gx),
      iy = Math.floor(gy),
      fx = gx - ix,
      fy = gy - iy;
    return (
      (px(ix, iy) * (1 - fx) + px(ix + 1, iy) * fx) * (1 - fy) +
      (px(ix, iy + 1) * (1 - fx) + px(ix + 1, iy + 1) * fx) * fy
    );
  };
}
