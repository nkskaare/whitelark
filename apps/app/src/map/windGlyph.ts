// The wind symbols, one look everywhere: the ground arrows and barbs (map icons) and the 3D ones aloft are built from
// the same shapes. Thin lines in the map's ink (aloft with a halo in the wind's colour); line widths and the arrow head are in
// screen pixels, so a short arrow is as crisp as a long one. Shapes are triangles in px: x along the symbol (arrows:
// tail 0 → tip; barbs: the point 0 → up the staff towards where the wind comes from), y to the right of x.
import type { Map as MlMap } from 'maplibre-gl';
import { scaleColor, type Scale } from '@whitelark/core';

export type Tri = [number, number][];

/** In screen pixels: the ink line, the halo on each side of it, the arrow head's length and half width. */
export const INK_PX = 1.6,
  HALO_PX = 2.2,
  HEAD_PX = 8,
  HEAD_W_PX = 4.5;
/** A barb's staff on the ground, px. */
export const BARB_STAFF_PX = 26;
export const KNOTS = 1.943844;
export const BARB_MAX = 150;
/** The fastest wind with its own ground arrow, m/s (faster ones share it). */
export const ARROW_MAX = 40;

/** A ground arrow's length for a speed (m/s), px: longer = stronger. */
export function arrowLengthPx(ms: number) {
  const pts: [number, number][] = [
    [1, 10],
    [8, 18],
    [20, 30],
    [ARROW_MAX, 38],
  ];
  if (ms <= pts[0][0]) return pts[0][1];
  for (let k = 1; k < pts.length; k++)
    if (ms <= pts[k][0]) {
      const [x0, y0] = pts[k - 1],
        [x1, y1] = pts[k];
      return y0 + ((ms - x0) / (x1 - x0)) * (y1 - y0);
    }
  return pts[pts.length - 1][1];
}

/** A line from a to b, w wide, its ends squared off w/2 past each point (so joints close). */
function seg(a: [number, number], b: [number, number], w: number): Tri {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l = Math.hypot(dx, dy) || 1,
    ux = dx / l,
    uy = dy / l,
    h = w / 2;
  const nx = -uy * h,
    ny = ux * h,
    a0: [number, number] = [a[0] - ux * h, a[1] - uy * h],
    b0: [number, number] = [b[0] + ux * h, b[1] + uy * h];
  return [
    [a0[0] + nx, a0[1] + ny],
    [b0[0] + nx, b0[1] + ny],
    [b0[0] - nx, b0[1] - ny],
    [a0[0] + nx, a0[1] + ny],
    [b0[0] - nx, b0[1] - ny],
    [a0[0] - nx, a0[1] - ny],
  ];
}

/** An arrow L px long, tail at 0: a shaft and an open head, lines INK_PX wide, grown by g on every side (the halo). */
export function arrowGlyph(L: number, g = 0): Tri {
  const w = INK_PX + 2 * g,
    hl = Math.min(HEAD_PX, 0.45 * L),
    hw = Math.min(HEAD_W_PX, 0.25 * L);
  return [...seg([0, 0], [L, 0], w), ...seg([L, 0], [L - hl, -hw], w), ...seg([L, 0], [L - hl, hw], w)];
}

/**
 * A barb for `kt` knots with an S px staff: pennant 50 kt, barb 10, half barb 5, feathers on the right; calm is a
 * ring. Lines INK_PX wide, grown by g on every side (the halo).
 */
export function barbGlyph(kt: number, S: number, g = 0): Tri {
  kt = Math.min(BARB_MAX, Math.round(kt / 5) * 5);
  const w = INK_PX + 2 * g,
    out: Tri = [];
  if (kt < 5) {
    const r = 5;
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6,
        b = ((k + 1) * Math.PI) / 6;
      out.push(...seg([r * Math.cos(a), r * Math.sin(a)], [r * Math.cos(b), r * Math.sin(b)], w));
    }
    return out;
  }
  const step = 0.15 * S,
    len = 0.42 * S,
    lean = 0.12 * S;
  out.push(...seg([0, 0], [S, 0], w));
  const pennants = Math.floor(kt / 50),
    rest = kt - pennants * 50,
    full = Math.floor(rest / 10),
    half = rest - full * 10 >= 5;
  let x = S;
  for (let k = 0; k < pennants; k++, x -= step + 0.04 * S) {
    const p: [number, number][] = [
      [x, 0],
      [x + 0.03 * S, len],
      [x - step, 0],
    ];
    out.push(...p, ...seg(p[0], p[1], w), ...seg(p[1], p[2], w));
  }
  for (let k = 0; k < full; k++, x -= step) out.push(...seg([x, 0], [x + lean, len], w));
  if (half) {
    if (!pennants && !full) x -= step; // a lone half barb sits away from the tip
    out.push(...seg([x, 0], [x + lean / 2, len / 2], w));
  }
  return out;
}

/** CSS hex to 0..1 rgb. */
export function rgbOf(hex: string): [number, number, number] {
  const h = hex.replace('#', ''),
    n = (i: number) => parseInt(h.length === 3 ? h[i] + h[i] : h.slice(2 * i, 2 * i + 2), 16) / 255;
  return [n(0), n(1), n(2)];
}

/** The halo's colour for a speed (m/s), 0..1 rgba. */
export function haloColor(scale: Scale, ms: number): number[] {
  const [r, g, b] = scaleColor(scale, ms);
  return [r / 255, g / 255, b / 255, 0.95];
}

/**
 * A map icon of a glyph: x drawn upwards (the map rotates it), the anchor (glyph point `at`) at the image's centre,
 * at 2× for sharp edges.
 */
export function iconOf(layers: { tri: Tri; rgba: number[] }[], at: number, R: number): ImageData {
  const S = 2,
    side = Math.ceil(2 * R * S),
    c = document.createElement('canvas');
  c.width = c.height = side;
  const ctx = c.getContext('2d')!;
  for (const { tri, rgba } of layers) {
    ctx.fillStyle = `rgba(${rgba
      .slice(0, 3)
      .map((v) => Math.round(v * 255))
      .join()},${rgba[3]})`;
    ctx.beginPath(); // one path per colour: overlapping triangles don't darken
    for (let k = 0; k + 2 < tri.length; k += 3) {
      for (let q = 0; q < 3; q++) {
        const [u, v] = tri[k + q],
          X = (R + v) * S,
          Y = (R - (u - at)) * S;
        if (q) ctx.lineTo(X, Y);
        else ctx.moveTo(X, Y);
      }
      ctx.closePath();
    }
    ctx.fill('nonzero');
  }
  return ctx.getImageData(0, 0, side, side);
}

/**
 * The ground wind icons in one atlas for the graphics card (windGl.ts), in this ink: arrows per m/s (cells 0–39, for
 * 1–40 m/s), centred on their point; then barbs per 5 kt (cells 40–70, for 0–150 kt), the staff from the point. No
 * halo: a halo in the wind's colour could disagree with the wind field under it (another grid, another hour). The 3D
 * ones aloft get theirs as they lift. Images at 2×; `sides` is each icon's side in image pixels, top-left in its cell.
 */
export type WindAtlas = { image: ImageData; cols: number; cell: number; sides: Float32Array };
export function windAtlas(ink: string): WindAtlas {
  const inkC = [...rgbOf(ink), 1],
    margin = HALO_PX + INK_PX + 1,
    icons: ImageData[] = [];
  for (let ms = 1; ms <= ARROW_MAX; ms++) {
    const L = arrowLengthPx(ms);
    icons.push(iconOf([{ tri: arrowGlyph(L), rgba: inkC }], L / 2, L / 2 + margin));
  }
  for (let kt = 0; kt <= BARB_MAX; kt += 5)
    icons.push(iconOf([{ tri: barbGlyph(kt, BARB_STAFF_PX), rgba: inkC }], 0, BARB_STAFF_PX * 1.1 + margin));
  const cell = Math.max(...icons.map((i) => i.width)),
    cols = Math.ceil(Math.sqrt(icons.length)),
    rows = Math.ceil(icons.length / cols);
  const image = new ImageData(cols * cell, rows * cell),
    sides = new Float32Array(icons.length);
  icons.forEach((ic, k) => {
    sides[k] = ic.width;
    const x0 = (k % cols) * cell,
      y0 = Math.floor(k / cols) * cell;
    for (let y = 0; y < ic.height; y++)
      image.data.set(ic.data.subarray(y * ic.width * 4, (y + 1) * ic.width * 4), ((y0 + y) * image.width + x0) * 4);
  });
  return { image, cols, cell, sides };
}

/** `arrow`, the stations' arrow (with a white halo over the station dots), as a map icon (added, or redrawn in place). */
export function setWindIcons(m: MlMap) {
  const put = (id: string, img: ImageData) =>
    m.hasImage(id) ? m.updateImage(id, img) : m.addImage(id, img, { pixelRatio: 2 });
  const margin = HALO_PX + INK_PX + 1;
  const L = 24;
  put(
    'arrow',
    iconOf(
      [
        { tri: arrowGlyph(L, HALO_PX), rgba: [1, 1, 1, 1] },
        { tri: arrowGlyph(L), rgba: [0, 0, 0, 1] },
      ],
      L / 2,
      L / 2 + margin,
    ),
  );
}
