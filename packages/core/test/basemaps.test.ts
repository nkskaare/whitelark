import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASEMAPS, basemap } from '../src/basemaps';
import { shape, inShapeGrown, boxAgainstShape } from '../src/shapes';
import type { LatLon } from '../src/domain';

const region = shape;
/** The Auto stacks with swisstopo and the Austrian maps (Topo, Grey). */
const auto = BASEMAPS.filter(
  (p) => p.label === 'Auto' && ['ch', 'at'].every((c) => p.under?.some((u) => basemap(u.id).footprint?.shape === c)),
);

/** The masked maps of a stack, top first: which of them draws at a place (overlays such as contour lines left out). */
const topAt = (stack: (typeof BASEMAPS)[number], p: LatLon) =>
  [...(stack.under ?? [])]
    .reverse()
    .map((u) => basemap(u.id))
    .find((m) => !m.layerOnly && m.footprint && inShapeGrown(region(m.footprint.shape), p, m.footprint.growKm))?.id;

/**
 * Every 300 m over the Swiss and Liechtenstein border with Austria, from the Rhine south of Lake Constance to the
 * Italian border. (On the lake and Austria's own shore of it, OpenTopoMap shows, as along Austria's other borders.)
 */
function* border() {
  for (let lon = 9.45; lon <= 10.55; lon += 0.004)
    for (let lat = 46.75; lat <= 47.45; lat += 0.0027) yield { lat, lon };
}

/** Every 300 m over a box, near two outlines: within 3 km of both. */
function* nearBoth(a: string, b: string, south: number, north: number, west: number, east: number) {
  for (let lon = west; lon <= east; lon += 0.004)
    for (let lat = south; lat <= north; lat += 0.0027) {
      const p = { lat, lon };
      if (inShapeGrown(region(a), p, 3) && inShapeGrown(region(b), p, 3)) yield p;
    }
}

test('Auto: along the Swiss–Austrian border, every place gets swisstopo or an Austrian map, never a gap', () => {
  const ch = region('ch'),
    at = region('at');
  for (const stack of auto) {
    let checked = 0;
    for (const p of border()) {
      // Along the shared border: within 3 km of both outlines, inside either or in a sliver between them. (Along
      // Austria's other borders, Italy's too, the Austrian maps stop short, by design, and OpenTopoMap shows there.)
      if (!inShapeGrown(ch, p, 3) || !inShapeGrown(at, p, 3) || inShapeGrown(region('it'), p, 3)) continue;
      checked++;
      assert.ok(topAt(stack, p), `${stack.id}: nothing at ${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`);
    }
    assert.ok(checked > 1000, `${stack.id}: ${checked} places`);
  }
});

test('Auto: each country gets its own map, and swisstopo the first 2 km of Austria', () => {
  for (const stack of auto) {
    const maps = stack.under!.map((u) => basemap(u.id));
    const swiss = maps.find((m) => m.footprint?.shape === 'ch')!;
    const austrian = [...maps].reverse().find((m) => m.footprint?.shape === 'at')!; // the top one: BEV
    assert.ok(maps.indexOf(swiss) > maps.indexOf(austrian), `${stack.id}: swisstopo above the Austrian maps`);
    for (const [name, p] of [
      ['Davos', { lat: 46.8, lon: 9.84 }],
      ['Vaduz', { lat: 47.14, lon: 9.52 }],
      ['Steg', { lat: 47.115, lon: 9.57 }],
      ['Ruggell, Liechtenstein (in Austria by Natural Earth)', { lat: 47.245, lon: 9.53 }],
      ['Mauren, Liechtenstein', { lat: 47.22, lon: 9.545 }],
      ['Samnaun', { lat: 46.94, lon: 10.36 }],
      ['Val Müstair', { lat: 46.63, lon: 10.43 }],
    ] as const)
      assert.equal(topAt(stack, p), swiss.id, `${stack.id}: ${name}`);
    for (const [name, p] of [
      ['Galtür', { lat: 46.97, lon: 10.19 }],
      ['Bludenz', { lat: 47.155, lon: 9.82 }],
      ['Lech', { lat: 47.21, lon: 10.14 }],
      ['Bregenz', { lat: 47.5, lon: 9.75 }],
      ['Innsbruck', { lat: 47.27, lon: 11.39 }],
      ['Nauders, Austria, 2.5 km from Switzerland', { lat: 46.89, lon: 10.5 }],
    ] as const)
      assert.equal(topAt(stack, p), austrian.id, `${stack.id}: ${name}`);
  }
});

test('Auto: around Mont Blanc and along the Swiss–Italian border, a national map everywhere, each in its own country', () => {
  for (const stack of auto) {
    let checked = 0;
    // Geneva to the Simplon (France, Switzerland, Italy), and the Simplon to the Stelvio (Switzerland, Italy).
    for (const [a, b, box] of [
      ['ch', 'fr', [45.8, 46.45, 5.95, 7.1]],
      ['fr', 'it', [45.6, 46.0, 6.75, 7.1]],
      ['ch', 'it', [45.8, 46.65, 7.0, 10.5]],
    ] as const)
      for (const p of nearBoth(a, b, ...box)) {
        checked++;
        assert.ok(topAt(stack, p), `${stack.id}: nothing at ${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`);
      }
    assert.ok(checked > 3000, `${stack.id}: ${checked} places`);
    for (const [name, p, want] of [
      ['Chamonix', { lat: 45.92, lon: 6.87 }, 'ign'],
      ['Annecy', { lat: 45.9, lon: 6.13 }, 'ign'],
      ['Geneva', { lat: 46.2, lon: 6.15 }, 'swisstopo'],
      ['Verbier', { lat: 46.1, lon: 7.23 }, 'swisstopo'],
      ['Zermatt', { lat: 46.02, lon: 7.75 }, 'swisstopo'],
      ['Val Müstair', { lat: 46.63, lon: 10.43 }, 'swisstopo'],
      ['Courmayeur', { lat: 45.79, lon: 6.97 }, 'igmi'],
      ['Aosta', { lat: 45.74, lon: 7.32 }, 'igmi'],
      ['Cervinia', { lat: 45.93, lon: 7.63 }, 'igmi'],
      ['Livigno', { lat: 46.54, lon: 10.13 }, 'igmi'],
      ['Bormio', { lat: 46.47, lon: 10.37 }, 'igmi'],
      ['Cortina', { lat: 46.54, lon: 12.14 }, 'igmi'],
    ] as const)
      assert.equal(topAt(stack, p)?.replace('-grey', ''), want, `${stack.id}: ${name}`);
  }
});

test("every map a stack names exists, and fits the stack's layers", () => {
  for (const p of BASEMAPS) for (const u of p.under ?? []) assert.equal(basemap(u.id).id, u.id, `${p.id}: ${u.id}`);
  assert.ok(
    Math.max(...BASEMAPS.map((p) => p.under?.length ?? 0)) <= 8,
    'MapView has eight layers underneath (BASE_LAYERS)',
  );
});

test('boxAgainstShape: inside, outside, or across the outline', () => {
  const at = region('at');
  assert.equal(boxAgainstShape(at, { south: 47.2, north: 47.3, west: 11.3, east: 11.45 }, -1.5), 'inside', 'Innsbruck');
  assert.equal(boxAgainstShape(at, { south: 46.75, north: 46.85, west: 9.8, east: 9.9 }, 0), 'outside', 'Davos');
  assert.equal(
    boxAgainstShape(at, { south: 47.0, north: 47.3, west: 9.4, east: 9.8 }, 0),
    'edge',
    'over the Rhine and Liechtenstein',
  );
  assert.equal(
    boxAgainstShape(region('ch'), { south: 47.28, north: 47.3, west: 9.58, east: 9.62 }, 4),
    'edge',
    'Austria, within 4 km of Switzerland',
  );
  assert.equal(
    boxAgainstShape(region('ch'), { south: 47.2, north: 47.3, west: 11.3, east: 11.45 }, 4),
    'outside',
    'Innsbruck, for swisstopo',
  );
});
