// Writes src/outlines.ts: the source registry's country outlines (docs/PLAN-regions.md), from Natural Earth's Admin 0
// countries at 1:10 m (public domain). Each ring simplified (Douglas–Peucker, 0.015°, about 1.5 km; 0.005° for the
// Alpine countries, whose national maps meet at their border in Auto) and rounded to 0.001°; rings that simplify to
// fewer than four points are dropped. Run from packages/core, with the GeoJSON downloaded:
//
//   curl -LO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson
//   npx tsx scripts/outlines.ts ne_10m_admin_0_countries.geojson [ids...]
//
// With ids (`at`), only those countries are rewritten and the others kept as they are: Norway's and Sweden's came from
// an older Natural Earth download, and today's differs by a point here and there (Switzerland's is the same).
// To add a country: its region id and Natural Earth's ADM0_A3 codes below (Monaco goes with France: Plan IGN draws it). Liechtenstein goes with Switzerland: its
// sources (SLF, MeteoSwiss, swisstopo) cover it, and the Swiss map must reach Austria's border there.
import { readFileSync, writeFileSync } from 'node:fs';

const COUNTRIES: Record<string, string[]> = {
  no: ['NOR'],
  se: ['SWE'],
  ch: ['CHE', 'LIE'],
  at: ['AUT'],
  fr: ['FRA', 'MCO'],
  it: ['ITA', 'SMR', 'VAT'],
};
const TOLERANCE = 0.015;
/** Finer outlines where two national maps meet (basemaps.ts `area`): at 0.015°, Austria's cut 3 km off at Feldkirch. */
const FINE: Record<string, number> = { ch: 0.005, at: 0.005, fr: 0.005, it: 0.005 };
/** Only the rings inside this box [west, south, east, north]: France in Europe (with Corsica), not its overseas parts. */
const KEEP: Record<string, [number, number, number, number]> = { fr: [-6, 41, 10, 52] };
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

const round = (p: Pt): Pt => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000];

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
for (const [id, a3] of Object.entries(COUNTRIES)) {
  if (only.length && !only.includes(id)) continue;
  out[id] = a3.flatMap((code) => {
    const f = ne.features.find((x) => x.properties.ADM0_A3 === code);
    if (!f) throw new Error(`${code} not in ${file}`);
    const polys = (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]) as Pt[][][];
    return polys
      .flat()
      .filter((ring) => inside(ring, KEEP[id]))
      .map((ring) => simplify(ring, FINE[id] ?? TOLERANCE).map(round))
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
