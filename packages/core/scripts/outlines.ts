// Writes src/outlines.ts: the source registry's country outlines (docs/PLAN-regions.md), from Natural Earth's Admin 0
// countries at 1:10 m (public domain). Each ring simplified (Douglas–Peucker, 0.015°, about 1.5 km; 0.005° for the
// Alpine countries, whose national maps meet at their border in Auto) and rounded to 0.001° (0.0001° for finer tolerances); rings that simplify to
// fewer than four points are dropped. Run from packages/core, with the GeoJSON downloaded:
//
//   curl -LO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson
//   npx tsx scripts/outlines.ts ne_10m_admin_0_countries.geojson [ids...]
//
// With ids (`at`), only those countries are rewritten and the others kept as they are: Norway's and Sweden's came from
// an older Natural Earth download, and today's differs by a point here and there (Switzerland's is the same).
// Austria's isn't Natural Earth's, which is off by 740 m typically and 3 km at worst there: it is BEV's border, 1:250 000
// (CC BY 4.0), written in the same form by pipeline/packs (`uv run build_bev_topo.py --border cache/austria.geojson`):
//
//   npx tsx scripts/outlines.ts ../../pipeline/packs/cache/austria.geojson at
//
// The one our own map of France stops at (`fr-ign`) is IGN's border, from our tiles
// (`uv run build_ign_map.py all --border cache/france.geojson`). So are Italy's (`it-igmi`), Sweden's (`se-lm`) and Norway's (`no-kv`), from
// the tile sets the local Worker serves:
//
//   uv run border.py igmi-topo IT-IGMI cache/italy.geojson              # in pipeline/packs
//   uv run border.py lantmateriet-topo SE-LM cache/sweden.geojson
//   uv run border.py kartverket-n50 NO-KV cache/norway.geojson
//   npx tsx scripts/outlines.ts ../../pipeline/packs/cache/italy.geojson it-igmi
//   npx tsx scripts/outlines.ts ../../pipeline/packs/cache/sweden.geojson se-lm
//   npx tsx scripts/outlines.ts ../../pipeline/packs/cache/norway.geojson no-kv
//
// Switzerland's aerial photos are cut at swisstopo's border (`ch-swisstopo`; swissBOUNDARIES3D, open with credit), from its
// API: the features CH and LI of
// https://api3.geo.admin.ch/rest/services/api/MapServer/ch.swisstopo.swissboundaries3d-land-flaeche.fill/CH?geometryFormat=geojson&sr=4326
// put in one file as `{ features: [{ properties: { ADM0_A3: 'CH-SWISSTOPO' }, geometry }, …] }`, outer rings only (the
// photos cover Büsingen and Campione).
//
// IGMI's own picture map keeps Natural Earth's `it`, so offline packs hold the same tiles.
//
// Each country's outline is defined in the maps' country folder (src/maps/<country>/outline.ts, listed in
// src/maps/outlines.ts): its Natural Earth codes, tolerance and the box to keep. To add a country, add its outline.ts
// there and run this with its id.
import { readFileSync, writeFileSync } from 'node:fs';
import { COUNTRY_OUTLINES } from '../src/maps/outlines';

const inside = (ring: Pt[], b?: [number, number, number, number]) =>
  !b || ring.every(([x, y]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);

type Pt = [number, number];

function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts;
  const a = pts[0],
    b = pts[pts.length - 1];
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    l2 = dx * dx + dy * dy;
  let best = 0,
    at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
    const d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    if (d > best) {
      best = d;
      at = i;
    }
  }
  if (best <= tol) return [a, b];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

const round =
  (steps: number) =>
  ([x, y]: Pt): Pt => [Math.round(x * steps) / steps, Math.round(y * steps) / steps];

const file = process.argv[2];
if (!file) throw new Error('usage: tsx scripts/outlines.ts ne_10m_admin_0_countries.geojson');
const ne = JSON.parse(readFileSync(file, 'utf8')) as {
  features: { properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }[];
};

const [head, body] = readFileSync('src/outlines.ts', 'utf8').split(
  '\nexport const OUTLINES: Record<string, [number, number][][]> = ',
);
const out: Record<string, Pt[][]> = JSON.parse(body.trim().replace(/;$/, ''));
const only = process.argv.slice(3);
for (const { id, naturalEarth: a3, tolerance, keep } of COUNTRY_OUTLINES) {
  if (only.length && !only.includes(id)) continue;
  out[id] = a3.flatMap((code) => {
    const f = ne.features.find((x) => x.properties.ADM0_A3 === code);
    if (!f) throw new Error(`${code} not in ${file}`);
    const polys = (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]) as Pt[][][];
    return polys
      .flat()
      .filter((ring) => inside(ring, keep))
      .map((ring) => simplify(ring, tolerance).map(round(tolerance < 0.001 ? 10_000 : 1000)))
      .filter((ring) => ring.length >= 4);
  });
  console.log(
    id,
    out[id].length,
    'rings',
    out[id].reduce((n, r) => n + r.length, 0),
    'points',
  );
}

writeFileSync(
  'src/outlines.ts',
  `${head}\nexport const OUTLINES: Record<string, [number, number][][]> = ${JSON.stringify(out)};\n`,
);
