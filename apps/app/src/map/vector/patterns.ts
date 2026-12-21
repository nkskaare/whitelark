// The dots of the vector maps' scree and moraine, after IGMI's signs (docs/PLAN-italy-map.md): small repeating pictures,
// drawn here when MapLibre first asks for one, so there is no image file to host.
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

/** Gives the map the patterns its vector maps ask for. */
export function addPatterns(m: MlMap) {
  m.on('styleimagemissing', ({ id }) => {
    if (DOTS[id] && !m.hasImage(id)) m.addImage(id, draw(DOTS[id]), { pixelRatio: RATIO });
  });
}
