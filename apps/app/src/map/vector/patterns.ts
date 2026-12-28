// The vector maps' small pictures, drawn here when MapLibre first asks for one, so there is no image file to host: the
// dots of scree and moraine, after IGMI's signs (docs/PLAN-italy-map.md), the dashes of bogs, and the signs of huts,
// summit crosses, springs and the like (signs.ts).
import type { Map as MlMap } from 'maplibre-gl';
import { SIGNS } from './signs';

/** Dots on the dark ground of the Night look. */
const LIGHT = 'rgba(190,182,170,0.5)';
/** Dots of the High contrast look. */
const DARK = 'rgba(0,0,0,0.9)';
/** Each pattern: the picture's side in screen pixels, how many dots, and their radius from and to. */
const DOTS: Record<string, { side: number; count: number; radius: [number, number]; color?: string }> = {
  'dots-scree': { side: 96, count: 64, radius: [0.6, 1.1] },
  'dots-moraine': { side: 96, count: 49, radius: [0.9, 1.7] },
  'dots-dark-scree': { side: 96, count: 64, radius: [0.7, 1.2], color: DARK },
  'dots-dark-moraine': { side: 96, count: 49, radius: [1, 1.8], color: DARK },
  'dots-light-scree': { side: 96, count: 64, radius: [0.6, 1.1], color: LIGHT },
  'dots-light-moraine': { side: 96, count: 49, radius: [0.9, 1.7], color: LIGHT },
};
// Scree in three grades, as on the Swiss map: fine and close, so that it reads as a tone.
for (const [look, color] of [
  ['dots', 'rgba(45,42,40,0.8)'],
  ['dots-dark', DARK],
  ['dots-light', LIGHT],
])
  Object.assign(DOTS, {
    [`${look}-grade-1`]: { side: 128, count: 400, radius: [0.45, 0.75], color },
    [`${look}-grade-2`]: { side: 128, count: 625, radius: [0.5, 0.85], color },
    [`${look}-grade-3`]: { side: 128, count: 900, radius: [0.55, 0.95], color },
  });
const RATIO = 2;

function draw({ side, count, radius, color = 'rgba(74,69,64,0.75)' }: (typeof DOTS)[string]): ImageData {
  const px = side * RATIO,
    ctx = new OffscreenCanvas(px, px).getContext('2d')!;
  ctx.scale(RATIO, RATIO);
  ctx.fillStyle = color;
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

/** A bog: short level dashes in blue, every other row moved half a step. */
const marsh = (color = 'rgba(74,147,196,0.75)') =>
  picture(24, (ctx) => {
    ctx.fillStyle = color;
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
  marsh: () => marsh(),
  'marsh-winter': () => marsh('rgba(150,178,200,0.45)'),
  'marsh-brown': marshBrown,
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
