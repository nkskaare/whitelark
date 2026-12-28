import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASEMAPS, basemap } from '../src/basemaps';
import { shape, inShapeGrown, boxAgainstShape } from '../src/shapes';
import { isTileset } from '../src/tileSources';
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
    .find((m) => m.footprint && inShapeGrown(region(m.footprint.shape), p, m.footprint.growKm))?.id;

test('Auto: each country gets its own map, and swisstopo’s goes over its neighbours’ own maps, under our drawings of them', () => {
  for (const stack of auto) {
    const maps = stack.under!.map((u) => basemap(u.id));
    const swiss = maps.find((m) => m.footprint?.shape === 'ch')!;
    const austrian = [...maps].reverse().find((m) => m.footprint?.shape === 'at')!; // the top one
    const drawn = (m: (typeof maps)[number]) => isTileset(m.tiles!) && !!m.tiles.vector;
    for (const m of maps.filter((m) => ['at', 'it'].includes(m.footprint?.shape ?? '')))
      assert.equal(maps.indexOf(swiss) > maps.indexOf(m), !drawn(m), `${stack.id}: swisstopo and ${m.id}`);
    // Our own drawing, where the stack has it, ends at the exact border: swisstopo's map takes the strip past it.
    for (const [name, p] of [
      ['Davos', { lat: 46.8, lon: 9.84 }],
      ['Vaduz', { lat: 47.14, lon: 9.52 }],
      ['Steg', { lat: 47.115, lon: 9.57 }],
      ['Ruggell, Liechtenstein (in Austria by Natural Earth)', { lat: 47.245, lon: 9.53 }],
      ['Mauren, Liechtenstein', { lat: 47.22, lon: 9.545 }],
      ['Samnaun', { lat: 46.94, lon: 10.36 }],
      ['Val Müstair', { lat: 46.63, lon: 10.43 }],
    ] as const)
      assert.ok([swiss.id, 'swisstopo-topo'].includes(topAt(stack, p)!), `${stack.id}: ${name}`);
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

// The borders are walked for every map in maps.test.ts; these pin the choices made along them.
test('Auto: around Mont Blanc and along the Swiss–Italian border, each country gets its own map', () => {
  for (const stack of auto) {
    for (const [name, p, want] of [
      ['Chamonix', { lat: 45.92, lon: 6.87 }, 'ign-topo'],
      ['Annecy', { lat: 45.9, lon: 6.13 }, 'ign-topo'],
      ['Barre des Écrins', { lat: 44.92, lon: 6.36 }, 'ign-topo'],
      ['Lyon', { lat: 45.76, lon: 4.84 }, 'ign-topo'],
      ['Gavarnie, in the Pyrenees', { lat: 42.73, lon: -0.01 }, 'ign-topo'],
      ['Corte, in Corsica', { lat: 42.3, lon: 9.15 }, 'ign-topo'],
      ['Barcelona', { lat: 41.39, lon: 2.17 }, undefined],
      ['Geneva', { lat: 46.2, lon: 6.15 }, 'swisstopo-topo'],
      ['Verbier', { lat: 46.1, lon: 7.23 }, 'swisstopo-topo'],
      ['Zermatt', { lat: 46.02, lon: 7.75 }, 'swisstopo-topo'],
      ['Val Müstair', { lat: 46.63, lon: 10.43 }, 'swisstopo-topo'],
      ['Courmayeur', { lat: 45.79, lon: 6.97 }, 'igmi-topo'],
      ['Aosta', { lat: 45.74, lon: 7.32 }, 'igmi-topo'],
      ['Cervinia', { lat: 45.93, lon: 7.63 }, 'igmi-topo'],
      ['Livigno', { lat: 46.54, lon: 10.13 }, 'igmi-topo'],
      ['Bormio', { lat: 46.47, lon: 10.37 }, 'igmi-topo'],
      ['Cortina', { lat: 46.54, lon: 12.14 }, 'igmi-topo'],
    ] as const) {
      // Italy and Switzerland have a paper map, France none
      const paper =
        stack.id === 'topo-paper' ? want?.replace('igmi-topo', 'igmi').replace('swisstopo-topo', 'swisstopo') : want;
      assert.equal(topAt(stack, p)?.replace('-grey', ''), paper, `${stack.id}: ${name}`);
    }
  }
});

test('Satellite: the photos of each country end at its border', () => {
  const at = (lat: number, lon: number) => topAt(basemap('satellite'), { lat, lon });
  assert.equal(at(46.02, 7.75), 'swisstopo-ortho', 'Zermatt');
  assert.equal(at(46.2, 6.15), 'swisstopo-ortho', 'Geneva');
  assert.equal(at(45.92, 6.87), 'ign-ortho', 'Chamonix');
  assert.equal(at(45.93, 7.63), undefined, 'Cervinia: Esri');
  assert.equal(at(47.27, 11.4), 'basemap-at-ortho', 'Innsbruck');
  assert.equal(at(46.34, 10.17), undefined, "east of Poschiavo: Esri, not basemap.at's white tiles");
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
