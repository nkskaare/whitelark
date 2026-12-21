// The vector maps' small pictures, drawn here when MapLibre first asks for one, so there is no image file to host: the
// dots of scree and moraine, after IGMI's signs (docs/PLAN-italy-map.md), the dashes of bogs, and the signs of huts,
// shelters, emergency phones and fords.
import type { Map as MlMap } from 'maplibre-gl';

/** Each pattern: the picture's side in screen pixels, how many dots, and their radius from and to. */
const DOTS: Record<string, { side: number; count: number; radius: [number, number] }> = {
  'dots-scree': { side: 96, count: 81, radius: [0.35, 0.65] },
  'dots-moraine': { side: 96, count: 64, radius: [0.5, 1] },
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
  'stop-hut': sign('#1f1d1b', 'M9 2 L16 8 H14 V15 H4 V8 H2 Z'), // a house
  'stop-shelter': sign('#1f1d1b', 'M3 15 V8 L15 3 V15 H13 V8 L5 10 V15 Z'), // a roof on posts, open in front
  'stop-phone': sign('#c0342b', 'M3 3 H15 V15 H3 Z M8 5 V8 H5 V10 H8 V13 H10 V10 H13 V8 H10 V5 Z'), // a cross for help
  'stop-ford': sign(
    '#2f76a6',
    'M2 6 Q5.5 3 9 6 T16 6 V8 Q12.5 11 9 8 T2 8 Z M2 11 Q5.5 8 9 11 T16 11 V13 Q12.5 16 9 13 T2 13 Z',
  ),
};

/** Gives the map the pictures its vector maps ask for. */
export function addPatterns(m: MlMap) {
  m.on('styleimagemissing', ({ id }) => {
    if (PICTURES[id] && !m.hasImage(id)) m.addImage(id, PICTURES[id](), { pixelRatio: RATIO });
  });
}
