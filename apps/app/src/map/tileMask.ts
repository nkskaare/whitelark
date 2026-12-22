// The masks along a border, in Auto. A national map is drawn only inside its footprint (basemaps.ts `footprint`): a tile
// across the border is clipped to the shape grown by the footprint's margin, and a tile wholly outside is not fetched
// (MapView's whitelark-tile). The other way round, a map under one of our own tile sets has that country cut out.
import type { BBox, TileArea } from '@whitelark/core';

const ringBoxes = new WeakMap<[number, number][], BBox>();
function ringBox(ring: [number, number][]): BBox {
  let b = ringBoxes.get(ring);
  if (!b)
    ringBoxes.set(
      ring,
      (b = {
        south: Math.min(...ring.map((q) => q[1])),
        north: Math.max(...ring.map((q) => q[1])),
        west: Math.min(...ring.map((q) => q[0])),
        east: Math.max(...ring.map((q) => q[0])),
      }),
    );
  return b;
}

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/**
 * The area over a tile (`b` its box in degrees) of `w` × `h` pixels, in black: each ring of the outline filled, and
 * stroked with a round pen as wide as twice the margin, which grows the outline by the margin all round; a negative
 * margin rubs the stroke out instead, which shrinks it.
 */
function mask(a: TileArea, b: BBox, w: number, h: number): OffscreenCanvasRenderingContext2D {
  const ctx = new OffscreenCanvas(w, h).getContext('2d')!;
  const yN = mercY(b.north),
    yS = mercY(b.south);
  const px = (lon: number) => ((lon - b.west) / (b.east - b.west)) * w;
  const py = (lat: number) => ((yN - mercY(lat)) / (yN - yS)) * h;
  const kx = 111.32 * Math.cos((((b.south + b.north) / 2) * Math.PI) / 180);
  const grow = (a.growKm / ((b.east - b.west) * kx)) * w; // the margin in pixels: a web map tile is square on the ground
  const near = Math.abs(a.growKm),
    dLon = near / kx,
    dLat = near / 110.57;
  const rings = a.shape.rings.filter((ring) => {
    const r = ringBox(ring);
    return !(r.north < b.south - dLat || r.south > b.north + dLat || r.east < b.west - dLon || r.west > b.east + dLon);
  });
  const trace = (ring: [number, number][]) => {
    ctx.beginPath();
    ring.forEach(([lon, lat], i) => (i ? ctx.lineTo(px(lon), py(lat)) : ctx.moveTo(px(lon), py(lat))));
    ctx.closePath();
  };
  ctx.fillStyle = ctx.strokeStyle = '#000';
  ctx.lineWidth = 2 * Math.abs(grow);
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const ring of rings) {
    trace(ring);
    ctx.fill(); // one ring at a time: lakes come as rings of their own and must not cut holes
    if (grow > 0) ctx.stroke();
  }
  if (grow < 0) {
    ctx.globalCompositeOperation = 'destination-out';
    for (const ring of rings) {
      trace(ring);
      ctx.stroke();
    }
  }
  return ctx;
}

/** The tile's image (`b` its box in degrees), kept only inside the area. */
export async function clipTile(data: ArrayBuffer, a: TileArea, b: BBox): Promise<ImageBitmap> {
  const img = await createImageBitmap(new Blob([data]));
  const ctx = mask(a, b, img.width, img.height);
  ctx.globalCompositeOperation = 'source-in';
  ctx.drawImage(img, 0, 0);
  img.close();
  return ctx.canvas.transferToImageBitmap();
}

/** An image with these areas cut out of it: see-through there. */
export function cutOut(img: ImageBitmap, areas: TileArea[], b: BBox): ImageBitmap {
  const { width: w, height: h } = img;
  const ctx = new OffscreenCanvas(w, h).getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  img.close();
  ctx.globalCompositeOperation = 'destination-out';
  for (const a of areas) ctx.drawImage(mask(a, b, w, h).canvas, 0, 0);
  return ctx.canvas.transferToImageBitmap();
}
