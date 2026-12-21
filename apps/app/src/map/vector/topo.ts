// Our drawing of a country's topo map from its vector tiles, bottom layer first: Italy's (`igmi-topo`,
// pipeline/packs/build_igmi_map.py) and Sweden's (`lantmateriet-topo`, build_lantmateriet_map.py). The tiles name the
// same things the same way; what a country's data doesn't have is simply not drawn.
// Made for reading terrain: contour lines and rock first, a calm ground under them, colour only where it says something.
// The app's hillshade goes on top. No `glyphs` in the app's style: MapLibre draws labels with the device's own fonts,
// so nothing is fetched. Colours are `#rrggbb`, so the map's brightness and saturation can be worked in (look.ts).
import type { LayerSpecification } from 'maplibre-gl';

const FONT = ['Helvetica Neue', 'Arial', 'sans-serif'];
const BOLD = ['Helvetica Neue Bold', 'Arial Bold', 'sans-serif'];
const by = (...stops: unknown[]) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
const kind = (...pairs: string[]) => ['match', ['get', 'kind'], ...pairs];
const is = (...kinds: string[]) => ['in', ['get', 'kind'], ['literal', kinds]];
const onIce = (ice: string, land: string) => ['case', ['has', 'ice'], ice, land];
const halo = { 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 };

export function topo(source: string): LayerSpecification[] {
  const fill = (layer: string, paint: object, more: object = {}) => ({
    id: layer,
    type: 'fill',
    source,
    'source-layer': layer,
    paint,
    ...more,
  });
  const line = (id: string, layer: string, paint: object, more: object = {}) => ({
    id,
    type: 'line',
    source,
    'source-layer': layer,
    layout: { 'line-join': 'round' },
    paint,
    ...more,
  });
  type Label = { layout?: object; paint?: object; minzoom?: number; filter?: unknown };
  const label = (id: string, layer: string, text: unknown, { layout = {}, paint = {}, ...more }: Label) => ({
    id,
    type: 'symbol',
    source,
    'source-layer': layer,
    layout: { 'text-field': text, 'text-font': FONT, 'text-max-width': 8, ...layout },
    paint: { ...halo, ...paint },
    ...more,
  });
  return [
    fill('land', { 'fill-color': '#fbfaf6' }),
    fill('wood', {
      'fill-color': by(
        9,
        kind('birch', '#c3ddb0', 'broadleaf', '#b7d8a2', '#a9cf97'),
        14,
        kind('birch', '#dcebd0', 'broadleaf', '#d3e8c5', '#cbe3be'),
      ),
      'fill-opacity': 0.95,
    }),
    fill('ground', {
      'fill-color': kind(
        'rock',
        '#d9d6d1',
        'scree',
        '#e6e3dd',
        'moraine',
        '#ece9e2',
        'farm',
        '#f7efcf',
        'built',
        '#ebe0d6',
        '#ece9e2',
      ),
      'fill-opacity': 0.9,
    }),
    fill('marsh', { 'fill-pattern': 'marsh' }, { minzoom: 11.5 }),
    fill('ice', { 'fill-color': kind('snow', '#eef7fc', '#ddeff9') }),
    // IGMI's own signs for its scree and moraine (dots) and its rock (ticks down the slope, on the contour lines: a
    // wide line in short dashes). Nothing is worked out here: they stand only where IGMI's data says so.
    ...(['scree', 'moraine'] as const).map((k) => ({
      ...fill('ground', { 'fill-pattern': `dots-${k}` }, { minzoom: 12.5, filter: is(k) }),
      id: `dots-${k}`,
    })),
    line(
      'rock',
      'contour',
      {
        'line-color': '#3d3833',
        'line-opacity': by(12.5, 0.3, 14, 0.6),
        'line-width': by(13, 4, 14, 6, 16, 15),
        'line-dasharray': [0.13, 0.45],
      },
      { minzoom: 13, filter: ['has', 'rock'], layout: { 'line-cap': 'butt' } },
    ),
    line('ice-edge', 'ice', { 'line-color': '#7db6d6', 'line-width': by(10, 0.3, 15, 1) }, { minzoom: 11 }),
    line(
      'contour',
      'contour',
      {
        'line-color': onIce('#5a9cc6', '#b07a46'),
        'line-opacity': by(13, 0.55, 15, 0.8),
        'line-width': by(13, 0.5, 16, 1.1),
      },
      { minzoom: 13, filter: ['all', ['!', ['has', 'index']], ['!', ['has', 'fine']]] },
    ),
    // The 5 m lines where there is room for them.
    line(
      'contour-fine',
      'contour',
      {
        'line-color': onIce('#5a9cc6', '#b07a46'),
        'line-opacity': by(14.5, 0.25, 16, 0.6),
        'line-width': by(14.5, 0.35, 17, 0.8),
      },
      { minzoom: 14.5, filter: ['has', 'fine'] },
    ),
    line(
      'contour-index',
      'contour',
      {
        'line-color': onIce('#3f86b5', '#94602f'),
        'line-opacity': by(11, 0.45, 14, 0.9),
        'line-width': by(11, 0.4, 14, 1.1, 17, 2),
      },
      { minzoom: 11, filter: ['has', 'index'] },
    ),
    line('scarp', 'scarp', { 'line-color': '#6f6a64', 'line-width': by(14, 0.35, 17, 1.2) }, { minzoom: 14 }),
    fill('water', { 'fill-color': '#a9d3ee', 'fill-outline-color': '#4a93c4' }),
    line('stream', 'stream', { 'line-color': '#4a93c4', 'line-width': by(9, 0.4, 14, 1, 17, 2.4) }),
    fill('building', { 'fill-color': '#8a827a' }, { minzoom: 13.5 }),
    line('rail', 'rail', { 'line-color': '#55504b', 'line-width': by(9, 0.6, 15, 1.8) }),
    line(
      'road-case',
      'road',
      { 'line-color': '#7b7267', 'line-width': by(9, 0.8, 13, 2.6, 16, 7) },
      {
        filter: ['all', ['!', ['has', 'tunnel']], ['!', is('foot')]],
      },
    ),
    line(
      'road',
      'road',
      {
        'line-color': kind('motorway', '#e2894a', 'main', '#f3bd6b', '#ffffff'),
        'line-width': by(9, 0.4, 13, 1.6, 16, 5.4),
      },
      { filter: ['all', ['!', ['has', 'tunnel']], ['!', is('foot')]] },
    ),
    line(
      'track',
      'path',
      { 'line-color': '#5b4a3a', 'line-width': by(12, 0.6, 16, 1.8), 'line-dasharray': [6, 2] },
      {
        minzoom: 12,
        filter: is('track'),
      },
    ),
    line(
      'path',
      'path',
      { 'line-color': '#3c3a38', 'line-width': by(12, 0.5, 16, 1.6), 'line-dasharray': [3, 2] },
      {
        minzoom: 12.5,
        filter: is('path', 'ferrata'),
      },
    ),
    line(
      'boat',
      'path',
      { 'line-color': '#2f76a6', 'line-width': by(12, 0.8, 16, 1.6), 'line-dasharray': [4, 3] },
      { minzoom: 12, filter: is('boat') },
    ),
    // Marked trails stand out: red dashes in summer; in winter a line of crosses, as they are marked on the ground.
    line(
      'winter',
      'path',
      { 'line-color': '#8e3a8c', 'line-width': by(11, 0.6, 16, 1.4), 'line-dasharray': [1, 2.5] },
      { minzoom: 11, filter: ['any', is('winter', 'ski'), ['has', 'both']] },
    ),
    line(
      'trail',
      'path',
      { 'line-color': '#c0342b', 'line-width': by(11, 0.8, 16, 2.4), 'line-dasharray': [3, 1.5] },
      { minzoom: 11, filter: is('trail') },
    ),
    label('winter-cross', 'path', '×', {
      minzoom: 12.5,
      filter: ['any', is('winter'), ['has', 'both']],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 60,
        'text-size': 15,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-rotation-alignment': 'map',
      },
      paint: { 'text-color': '#8e3a8c', 'text-halo-width': 0.5 },
    }),
    line('power', 'power', { 'line-color': '#8a827a', 'line-width': by(12, 0.4, 16, 1) }, { minzoom: 12 }),
    line(
      'lift',
      'lift',
      { 'line-color': '#2b2b2b', 'line-width': by(12, 0.8, 16, 1.6) },
      {
        minzoom: 12,
        filter: ['!', is('goods')],
      },
    ),
    label('contour-label', 'contour', ['to-string', ['get', 'ele']], {
      minzoom: 13.5,
      filter: ['has', 'index'],
      layout: { 'symbol-placement': 'line', 'text-size': 10, 'symbol-spacing': 320 },
      paint: { 'text-color': onIce('#2f76a6', '#7d4f25') },
    }),
    label('stream-label', 'stream', ['get', 'name'], {
      minzoom: 13,
      layout: { 'symbol-placement': 'line', 'text-size': 11, 'symbol-spacing': 420 },
      paint: { 'text-color': '#2f76a6' },
    }),
    ...['ice', 'water'].map((layer) =>
      label(`${layer}-label`, layer, ['get', 'name'], {
        minzoom: 12,
        layout: { 'text-size': 11, 'text-padding': 20 },
        paint: { 'text-color': '#2f76a6' },
      }),
    ),
    label('area', 'place', ['get', 'name'], {
      minzoom: 13.5,
      filter: is('area'),
      layout: { 'text-size': 11, 'text-letter-spacing': 0.08 },
      paint: { 'text-color': '#7b7267' },
    }),
    // Names their mapmaker placed: each has the size it has on the paper map, the corner it stands from and its turn.
    ...(
      [
        ['note', 14.5, '#7b7267', 0],
        ['marsh', 12, '#3f86b5', 0],
        ['river', 10, '#2f76a6', 0],
        ['lake', 9, '#2f76a6', 0],
        ['ice', 11, '#2f76a6', 0],
        ['terrain', 10, '#1f1d1b', 1],
        ['facility', 12, '#8a2f28', 0],
      ] as const
    ).flatMap(([k, minzoom, color, more]) =>
      // Turned names lie on the map, the others stand upright on the screen: MapLibre takes that per layer.
      (['map', 'viewport'] as const).map((lies) =>
        label(`name-${k}-${lies}`, 'place', ['get', 'name'], {
          minzoom,
          filter: ['all', is(k), lies === 'map' ? ['has', 'turn'] : ['!', ['has', 'turn']]],
          layout: {
            'text-size': by(10, ['interpolate', ['linear'], ['get', 'size'], 10, 9, 30, 13 + more], 15, [
              'interpolate',
              ['linear'],
              ['get', 'size'],
              10,
              11,
              30,
              18 + more,
            ]),
            'text-anchor': ['coalesce', ['get', 'anchor'], 'center'],
            'text-rotate': ['coalesce', ['get', 'turn'], 0],
            'text-rotation-alignment': lies,
            'text-padding': 5,
            'symbol-sort-key': ['-', 0, ['get', 'size']],
          },
          paint: { 'text-color': color },
        }),
      ),
    ),
    // Huts, shelters, emergency phones, fords: a picture and, close in, the map's own word for it (`note`).
    {
      id: 'stop',
      type: 'symbol',
      source,
      'source-layer': 'stop',
      minzoom: 12,
      layout: {
        'icon-image': ['concat', 'stop-', ['get', 'kind']],
        'icon-allow-overlap': true,
        'icon-size': by(12, 0.7, 16, 1.1),
      },
    },
    label('hamlet', 'place', ['get', 'name'], {
      minzoom: 12.5,
      filter: is('hamlet'),
      layout: { 'text-size': 11 },
      paint: { 'text-color': '#3c3a38' },
    }),
    // Heights over a dot: the number stands beside it when there is room.
    {
      id: 'spot-dot',
      type: 'circle',
      source,
      'source-layer': 'spot',
      minzoom: 13,
      paint: { 'circle-radius': 1.2, 'circle-color': '#4a4540' },
    },
    label('spot', 'spot', ['to-string', ['get', 'ele']], {
      minzoom: 13,
      layout: {
        'text-size': 10,
        'text-variable-anchor': ['left', 'right', 'top'],
        'text-radial-offset': 0.4,
        'text-padding': 8,
      },
      paint: { 'text-color': '#4a4540' },
    }),
    label('village', 'place', ['get', 'name'], {
      minzoom: 11,
      filter: is('village'),
      layout: { 'text-size': by(11, 11, 15, 15) },
      paint: { 'text-color': '#1f1d1b' },
    }),
    label('peak', 'place', ['get', 'name'], {
      minzoom: 11.5,
      filter: is('peak', 'pass'),
      layout: {
        'text-size': by(11, 10.5, 15, 13),
        'text-font': BOLD,
        'text-padding': 6,
        'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'rank'], 0]], // the highest summit's name first
      },
      paint: { 'text-color': kind('pass', '#5b4a3a', '#1f1d1b') },
    }),
    // The tiles hold the province capitals from zoom 8, the other towns from 10.
    label('town', 'place', ['get', 'name'], {
      minzoom: 8,
      filter: is('town'),
      layout: { 'text-size': by(9, 11, 14, 18), 'text-font': BOLD },
      paint: { 'text-color': '#1f1d1b' },
    }),
  ] as LayerSpecification[];
}
