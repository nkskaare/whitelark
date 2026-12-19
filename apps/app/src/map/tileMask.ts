// A national map drawn only inside its country (basemaps.ts `area`, in Auto): a tile across the border is clipped to
// the country's outline grown by the area's margin; a tile wholly outside is not fetched (MapView's whitelark-tile).
import { REGIONS, type BBox, type BasemapProvider, type Region } from '@whitelark/core';

export type TileArea = { region: Region; growKm: number };

/** A map's area as the tile handler uses it; none for a map drawn wherever it has tiles. */
export function tileArea(p: BasemapProvider): TileArea | undefined {
  const region = p.area && REGIONS.find((r) => r.id === p.area!.region);
  return region?.outline ? { region, growKm: p.area!.growKm } : undefined;
}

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
 * The tile's image (`b` its box in degrees), kept only inside the area: each ring of the outline filled, and stroked
 * with a round pen as wide as twice the margin, which grows the outline by the margin all round; a negative margin
 * rubs the stroke out instead, which shrinks it.
 */
export async function clipTile(data: ArrayBuffer, a: TileArea, b: BBox): Promise<ImageBitmap> {
  const img = await createImageBitmap(new Blob([data]));
  const w = img.width,
    h = img.height;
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
  const rings = (a.region.outline ?? []).filter((ring) => {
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
  ctx.globalCompositeOperation = 'source-in';
  ctx.drawImage(img, 0, 0);
  img.close();
  return ctx.canvas.transferToImageBitmap();
}
