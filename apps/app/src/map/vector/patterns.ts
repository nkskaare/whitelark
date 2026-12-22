// The vector maps' small pictures, drawn here when MapLibre first asks for one, so there is no image file to host: the
// dots of scree and moraine, after IGMI's signs (docs/PLAN-italy-map.md), the dashes of bogs, and the signs of huts,
// summit crosses, springs and the like (signs.ts).
import type { Map as MlMap } from 'maplibre-gl';
import { SIGNS } from './signs';

/** Each pattern: the picture's side in screen pixels, how many dots, and their radius from and to. */
const DOTS: Record<string, { side: number; count: number; radius: [number, number] }> = {
  'dots-scree': { side: 96, count: 64, radius: [0.6, 1.1] },
  'dots-moraine': { side: 96, count: 49, radius: [0.9, 1.7] },
};
const RATIO = 2;

function draw({ side, count, radius }: (typeof DOTS)[string]): ImageData {
  const px = side * RATIO,
    ctx = new OffscreenCanvas(px, px).getContext('2d')!;
  ctx.scale(RATIO, RATIO);
  ctx.fillStyle = 'rgba(74,69,64,0.75)';
  // Always the same scatter: one dot in each cell of a grid, moved within it by a fixed sequence.
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const n = Math.ceil(Math.sqrt(count)),
    cell = side / n,
    edge = radius[1]; // kept off the picture's edge, so no dot is cut where it repeats
  for (let i = 0; i < count; i++) {
    const at = (k: number) => Math.max(edge, Math.min(side - edge, (k + 0.1 + 0.8 * next()) * cell));
    ctx.beginPath();
    ctx.arc(at(i % n), at(Math.floor(i / n)), radius[0] + (radius[1] - radius[0]) * next(), 0, 2 * Math.PI);
    ctx.fill();
  }
  return ctx.getImageData(0, 0, px, px);
}

/** A picture of `side` screen pixels, drawn by `paint`. */
function picture(side: number, paint: (ctx: OffscreenCanvasRenderingContext2D) => void): ImageData {
  const ctx = new OffscreenCanvas(side * RATIO, side * RATIO).getContext('2d')!;
  ctx.scale(RATIO, RATIO);
  paint(ctx);
  return ctx.getImageData(0, 0, side * RATIO, side * RATIO);
}

/**
 * Rock as IGMI draws it: hachures down the slope. Repeated along the contour lines in rock (a `line-pattern`, whose
 * height is the line's width), so each stroke stands across the line, pointing downhill. Tapered strokes of their own
 * length and slant, so they don't line up like a comb.
 */
const rockHachure = (start: number) => () => {
  const w = 40,
    h = 32,
    ctx = new OffscreenCanvas(w * RATIO, h * RATIO).getContext('2d')!;
  ctx.scale(RATIO, RATIO);
  ctx.fillStyle = 'rgba(20,18,17,0.95)';
  let seed = start;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5; i++) {
    const x = 3 + (i + 0.6 * next()) * ((w - 6) / 5),
      len = h * (0.55 + 0.45 * next()),
      y0 = (h - len) * next(),
      lean = (next() - 0.5) * 0.5 * len, // how far the foot is off the head: up to about 14 degrees
      bow = (next() - 0.5) * 3, // a slight curve
      thick = 1.1 + 0.9 * next();
    const [x1, y1, x2, y2] = [x, y0, x + lean, y0 + len],
      mx = x1 + 0.4 * (x2 - x1) + bow, // thickest above the middle, a wedge pointing downhill
      my = y1 + 0.4 * (y2 - y1);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(mx + thick, my, x2, y2);
    ctx.quadraticCurveTo(mx - thick, my, x1, y1);
    ctx.fill();
  }
  return ctx.getImageData(0, 0, w * RATIO, h * RATIO);
};

/** A bog: short level dashes in blue, every other row moved half a step. */
const marsh = () =>
  picture(24, (ctx) => {
    ctx.fillStyle = 'rgba(74,147,196,0.75)';
    for (const [x, y] of [
      [2, 3],
      [14, 9],
      [2, 15],
      [14, 21],
    ])
      ctx.fillRect(x, y, 8, 0.8);
  });

/** A bog as Lantmäteriet draws it: close level lines in brown. */
const marshBrown = () =>
  picture(24, (ctx) => {
    ctx.fillStyle = 'rgba(205,140,80,0.7)';
    for (let y = 1; y < 24; y += 4) ctx.fillRect(0, y, 24, 0.8);
  });

/** A sign: its shape filled over a white edge, so it reads on any ground. */
const sign = (color: string, path: string) => () =>
  picture(18, (ctx) => {
    const p = new Path2D(path);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke(p);
    ctx.fillStyle = color;
    ctx.fill(p, 'evenodd');
  });

const PICTURES: Record<string, () => ImageData> = {
  ...Object.fromEntries(Object.entries(DOTS).map(([id, d]) => [id, () => draw(d)])),
  marsh,
  'marsh-brown': marshBrown,
  'rock-hachure': rockHachure(11),
  'rock-hachure-2': rockHachure(23),
  'rock-hachure-3': rockHachure(37),
  ...Object.fromEntries(Object.entries(SIGNS).map(([kind, s]) => [`stop-${kind}`, sign(s.color, s.path)])),
};

/**
 * Gives the map the pictures its vector maps ask for. By the resolver, which the tile waits for: the "styleimagemissing"
 * event comes after the tile has its answer, so the first tile with a hut would be drawn without its sign.
 */
export function addPatterns(m: MlMap) {
  m.setMissingStyleImageResolver(async (id) => {
    if (PICTURES[id] && !m.hasImage(id)) m.addImage(id, PICTURES[id](), { pixelRatio: RATIO });
  });
}
