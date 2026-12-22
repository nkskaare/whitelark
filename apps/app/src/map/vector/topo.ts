// Our drawing of a country's topo map from its vector tiles, bottom layer first: Italy's (`igmi-topo`,
// pipeline/packs/build_igmi_map.py), Sweden's (`lantmateriet-topo`, build_lantmateriet_map.py), Austria's (`bev-topo-14`,
// build_bev_topo.py) and France's (`ign-topo`, build_ign_map.py). The tiles name the same things the same way; what a country's data doesn't have
// is simply not drawn.
// The colours, the lettering and the zooms names start at are the country's own (papers.ts).
// Made for reading terrain: contour lines and rock first, a calm ground under them, colour only where it says something.
// The app's hillshade goes on top. No `glyphs` in the app's style: MapLibre draws labels with the device's own fonts,
// so nothing is fetched. Colours are `#rrggbb`, so the map's brightness and saturation can be worked in (look.ts).
import type { LayerSpecification } from 'maplibre-gl';
import type { Paper } from './papers';

const FONT = ['Helvetica Neue', 'Arial', 'sans-serif'];
const BOLD = ['Helvetica Neue Bold', 'Arial Bold', 'sans-serif'];
const ITALIC = ['Helvetica Neue Italic', 'Arial Italic', 'sans-serif'];
const by = (...stops: unknown[]) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
const kind = (...pairs: (string | string[])[]) => ['match', ['get', 'kind'], ...pairs];
const is = (...kinds: string[]) => ['in', ['get', 'kind'], ['literal', kinds]];
const onIce = (ice: string, land: string) => ['case', ['has', 'ice'], ice, land];
/** The corner the mapmaker placed a name from, where the tiles say so. */
const corner = ['coalesce', ['get', 'anchor'], 'center'];
/** A name, with its height under it where the tiles say so. */
const withHeight = [
  'case',
  ['all', ['has', 'name'], ['has', 'ele']],
  ['concat', ['get', 'name'], '\n', ['get', 'ele']],
  ['coalesce', ['get', 'name'], ''],
];
const halo = { 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 };

export function topo(source: string, paper: Paper): LayerSpecification[] {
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
  const spot = label('spot', 'spot', ['to-string', ['get', 'ele']], {
    minzoom: 13,
    layout: {
      'text-size': by(13, 10.5, 16, 13),
      'text-variable-anchor': ['left', 'right', 'top'],
      'text-radial-offset': 0.4,
      'text-padding': paper.summitDot ? 2 : 8, // beside a summit's own name
    },
    paint: { 'text-color': '#4a4540' },
  });
  // Rock on the contour lines that cross it, where the data says rock: ticks down the slope (a wide line in short
  // dashes), or IGMI's hachures, tapered strokes down the slope drawn as a picture along the line (patterns.ts), over
  // the contour lines.
  // Three rows to a line: on it, and set off half a stroke uphill and downhill, each its own scatter, so the rock
  // fills in between the lines and is densest where they crowd, on the steepest rock.
  const hachures = (id: string, picture: string, side: number) =>
    line(
      id,
      'contour',
      {
        'line-pattern': picture,
        'line-opacity': by(12.5, 0.35, 14, side ? 0.6 : 0.85),
        'line-width': by(13, 6, 14, 10, 15, 16, 16, 26, 17, 40),
        'line-offset': by(13, 3 * side, 14, 5 * side, 15, 8 * side, 16, 13 * side, 17, 20 * side),
      },
      { minzoom: side ? 13.5 : 13, filter: ['has', 'rock'], layout: { 'line-cap': 'butt' } },
    );
  const rock = paper.rockStrokes
    ? [
        hachures('rock', 'rock-hachure', 0),
        hachures('rock-up', 'rock-hachure-2', 1),
        hachures('rock-down', 'rock-hachure-3', -1),
      ]
    : [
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
      ];
  return [
    fill('land', { 'fill-color': paper.land }),
    fill('wood', {
      'fill-color': by(
        9,
        kind(['birch', 'open'], paper.wood.far[2], 'broadleaf', paper.wood.far[1], paper.wood.far[0]),
        14,
        kind(['birch', 'open'], paper.wood.near[2], 'broadleaf', paper.wood.near[1], paper.wood.near[0]),
      ),
      'fill-opacity': 0.95,
    }),
    fill('ground', {
      'fill-color': kind(
        'rock',
        '#d9d6d1',
        'mineral', // bare ground not said to be rock or scree (France)
        '#e0ddd8',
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
    fill('marsh', { 'fill-pattern': paper.marsh }, { minzoom: 11.5 }),
    fill('ice', { 'fill-color': kind('snow', '#eef7fc', '#ddeff9') }),
    // IGMI's own signs for scree and moraine (dots). Nothing is worked out here: they stand only where the country's
    // data says so, as does rock below.
    ...(['scree', 'moraine'] as const).map((k) => ({
      ...fill('ground', { 'fill-pattern': `dots-${k}` }, { minzoom: 12.5, filter: is(k) }),
      id: `dots-${k}`,
    })),
    ...(paper.rockStrokes ? [] : rock),
    line(
      'crevasse',
      'crevasse',
      { 'line-color': '#4f8fb8', 'line-opacity': 0.8, 'line-width': by(14, 0.5, 17, 1.4) },
      { minzoom: 13.5 },
    ),
    line('ice-edge', 'ice', { 'line-color': '#7db6d6', 'line-width': by(10, 0.3, 15, 1) }, { minzoom: 11 }),
    line(
      'contour',
      'contour',
      {
        'line-color': onIce('#5a9cc6', paper.contour),
        'line-opacity': by(12, 0.45, 13, 0.55, 15, 0.8),
        'line-width': by(12, 0.4, 13, 0.5, 16, 1.1),
      },
      { minzoom: paper.contourFrom, filter: ['all', ['!', ['has', 'index']], ['!', ['has', 'fine']]] },
    ),
    // The 5 m lines where there is room for them.
    line(
      'contour-fine',
      'contour',
      {
        'line-color': onIce('#5a9cc6', paper.contour),
        'line-opacity': by(14.5, 0.25, 16, 0.6),
        'line-width': by(14.5, 0.35, 17, 0.8),
      },
      { minzoom: 14.5, filter: ['has', 'fine'] },
    ),
    line(
      'contour-index',
      'contour',
      {
        'line-color': onIce('#3f86b5', paper.contourIndex),
        'line-opacity': by(10, 0.35, 11, 0.45, 14, 0.9),
        'line-width': by(10, 0.3, 11, 0.4, 14, 1.1, 17, 2),
      },
      { minzoom: 10, filter: ['has', 'index'] },
    ),
    ...(paper.rockStrokes ? rock : []),
    line(
      'scarp',
      'scarp',
      { 'line-color': paper.scarp ?? '#6f6a64', 'line-width': by(14, paper.scarp ? 0.5 : 0.35, 17, 1.2) },
      { minzoom: 14 },
    ),
    // Teeth on the low side (the right, as the line runs), only where the tiles say: short dashes of a wide line, set
    // off to that side.
    ...(paper.scarp
      ? [
          line(
            'scarp-teeth',
            'scarp',
            {
              'line-color': paper.scarp,
              'line-width': by(14.5, 1.6, 17, 4),
              'line-offset': by(14.5, 0.8, 17, 2),
              'line-dasharray': [0.3, 1.2],
            },
            { minzoom: 14.5, filter: ['has', 'side'], layout: { 'line-cap': 'butt' } },
          ),
        ]
      : []),
    fill('water', { 'fill-color': paper.water, 'fill-outline-color': paper.waterLine }),
    line(
      'stream',
      'stream',
      { 'line-color': paper.waterLine, 'line-width': by(9, 0.4, 14, 1, 17, 2.4) },
      { filter: ['!', ['has', 'dry']] },
    ),
    // Dashed where it runs dry part of the year, where the tiles say so.
    line(
      'stream-dry',
      'stream',
      { 'line-color': paper.waterLine, 'line-width': by(9, 0.4, 14, 0.9, 17, 2), 'line-dasharray': [6, 2.5] },
      { filter: ['has', 'dry'] },
    ),
    // Rows of fences and nets against avalanches and falling rock; the single ones are so short that the round ends make
    // them a dot.
    line(
      'barrier',
      'barrier',
      { 'line-color': '#4a2f27', 'line-width': by(13, 0.8, 16, 2) },
      { minzoom: 13, layout: { 'line-cap': 'round' } },
    ),
    fill('building', { 'fill-color': '#8a827a' }, { minzoom: 13 }),
    line('rail', 'rail', { 'line-color': '#55504b', 'line-width': by(7, 0.4, 9, 0.6, 15, 1.8) }),
    line(
      'road-case',
      'road',
      {
        'line-color': kind('motorway', paper.road.mainEdge, 'main', paper.road.mainEdge, paper.road.edge),
        'line-width': by(5, 0.5, 9, 0.8, 13, 2.6, 16, 7),
      },
      {
        filter: ['all', ['!', ['has', 'tunnel']], ['!', is('foot')]],
      },
    ),
    line(
      'road',
      'road',
      {
        'line-color': kind('motorway', paper.road.motorway, 'main', paper.road.main, paper.road.other),
        'line-width': by(5, 0.3, 9, 0.4, 13, 1.6, 16, 5.4),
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
      { 'line-color': paper.trail, 'line-width': by(9, 0.6, 11, 0.8, 16, 2.4), 'line-dasharray': [3, 1.5] },
      { minzoom: 9, filter: is('trail') },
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
        minzoom: paper.from.lift,
        filter: ['!', is('goods', 'cableway')],
      },
    ),
    // Cableways for goods and for blasting avalanches loose: thinner, as nobody rides them.
    line(
      'cableway',
      'lift',
      { 'line-color': '#2b2b2b', 'line-width': by(13, 0.5, 16, 1), 'line-dasharray': [8, 3] },
      { minzoom: 13, filter: is('cableway') },
    ),
    label('contour-label', 'contour', ['to-string', ['get', 'ele']], {
      minzoom: 13.5,
      filter: ['has', 'index'],
      layout: { 'symbol-placement': 'line', 'text-size': by(13, 10, 16, 12), 'symbol-spacing': 320 },
      paint: { 'text-color': onIce('#2f76a6', '#7d4f25') },
    }),
    label('stream-label', 'stream', ['get', 'name'], {
      minzoom: paper.from.river,
      layout: { 'symbol-placement': 'line', 'text-size': 11, 'symbol-spacing': 420 },
      paint: { 'text-color': paper.waterName },
    }),
    ...['ice', 'water'].map((layer) =>
      label(`${layer}-label`, layer, ['get', 'name'], {
        minzoom: 12,
        layout: { 'text-size': 11, 'text-padding': 20 },
        paint: { 'text-color': paper.waterName },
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
        ['marsh', 12, paper.waterName, 0],
        ['river', 10, paper.waterName, 0],
        ['lake', 5, paper.waterName, 0],
        ['ice', 11, paper.waterName, 0],
        ['terrain', 6, paper.terrainName, 1],
        ['facility', 12, '#8a2f28', 0],
      ] as const
    ).flatMap(([k, minzoom, color, more]) =>
      // Turned names lie on the map, the others stand upright on the screen: MapLibre takes that per layer.
      (['map', 'viewport'] as const).map((lies) =>
        label(`name-${k}-${lies}`, 'place', ['get', 'name'], {
          minzoom,
          filter: ['all', is(k), lies === 'map' ? ['has', 'turn'] : ['!', ['has', 'turn']]],
          layout: {
            // By the size on the paper map: 10 to 30, larger when zoomed in.
            'text-size': by(10, ['interpolate', ['linear'], ['get', 'size'], 10, 11, 30, 16 + more], 15, [
              'interpolate',
              ['linear'],
              ['get', 'size'],
              10,
              14,
              30,
              24 + more,
            ]),
            'text-font': paper.italic && !['note', 'facility'].includes(k) ? ITALIC : FONT,
            'text-anchor': corner,
            'text-rotate': ['coalesce', ['get', 'turn'], 0],
            'text-rotation-alignment': lies,
            'text-padding': 5,
            'symbol-sort-key': ['-', 0, ['get', 'size']],
          },
          paint: { 'text-color': color },
        }),
      ),
    ),
    ...(paper.signsFirst ? [spot] : []), // drawn first, placed last
    // Chapels, springs, inns, car parks and the like: a small picture where there is room, the most useful first.
    {
      id: 'sign',
      type: 'symbol',
      source,
      'source-layer': 'stop',
      minzoom: 14,
      filter: ['has', 'minor'],
      layout: {
        'icon-image': ['concat', 'stop-', ['get', 'kind']],
        'icon-size': by(14, 0.65, 16, 0.95),
        'icon-padding': 1,
        'symbol-sort-key': ['get', 'minor'],
        'text-field': ['step', ['zoom'], '', 14.5, ['coalesce', ['get', 'name'], '']],
        'text-font': FONT,
        'text-size': by(14, 10, 16, 12),
        'text-max-width': 9,
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
        'text-radial-offset': 0.8,
        'text-justify': 'auto',
        'text-optional': true,
      },
      paint: { ...halo, 'text-color': ['match', ['get', 'kind'], ['spring', 'waterfall'], paper.waterName, '#5b4a3a'] },
    },
    // Huts, shelters, summit crosses, emergency phones, fords: a picture, with its name when the tiles have it there (Italy's; Sweden's
    // names are placed on their own) and there is room.
    {
      id: 'stop',
      type: 'symbol',
      source,
      'source-layer': 'stop',
      minzoom: paper.from.hut,
      filter: ['!', ['has', 'minor']],
      layout: {
        'icon-image': ['concat', 'stop-', ['get', 'kind']],
        'icon-allow-overlap': true,
        'icon-size': by(12, 0.7, 16, 1.1),
        'text-field': ['step', ['zoom'], '', paper.from.hut + 0.5, withHeight],
        'text-font': FONT,
        'text-size': by(12, 10.5, 16, 13),
        'text-max-width': 9,
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
        'text-radial-offset': 0.9,
        'text-justify': 'auto',
        'text-optional': true,
      },
      paint: { ...halo, 'text-color': '#8a2f28' },
    },
    label('hamlet', 'place', ['get', 'name'], {
      minzoom: 12.5,
      filter: is('hamlet'),
      layout: { 'text-size': by(12, 11.5, 16, 16), 'text-anchor': corner },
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
    ...(paper.signsFirst ? [] : [spot]),
    label('village', 'place', ['get', 'name'], {
      minzoom: paper.from.village,
      filter: is('village'),
      layout: {
        'text-size': by(11, 11.5, 15, 17),
        'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'size'], 0]], // the largest first, where the tiles say so
      },
      paint: { 'text-color': '#1f1d1b' },
    }),
    ...(paper.summitDot
      ? [
          {
            id: 'peak-dot',
            type: 'circle',
            source,
            'source-layer': 'place',
            minzoom: 11,
            filter: is('peak', 'pass'),
            paint: { 'circle-radius': by(11, 1.2, 15, 2.2), 'circle-color': kind('pass', '#5b4a3a', '#1f1d1b') },
          },
        ]
      : []),
    label('peak', 'place', withHeight, {
      minzoom: paper.from.peak,
      filter: is('peak', 'pass'),
      layout: {
        'text-size': by(11, 11, 15, 15),
        'text-font': BOLD,
        ...(paper.summitDot
          ? {
              'text-padding': 2,
              'text-variable-anchor': ['bottom', 'top', 'left', 'right'],
              'text-radial-offset': 0.5,
              'text-justify': 'auto',
            }
          : { 'text-padding': 6 }),
        'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'rank'], 0]], // the highest summit's name first
      },
      paint: { 'text-color': kind('pass', '#5b4a3a', '#1f1d1b') },
    }),
    // The tiles say from which zoom a town shows; where there is no room for all, the larger ones go first.
    label('town', 'place', ['get', 'name'], {
      minzoom: 4.5,
      filter: is('town'),
      layout: {
        'text-size': by(5, 11, 9, 13, 14, 21),
        'text-font': BOLD,
        'text-anchor': corner,
        'symbol-sort-key': ['-', 0, ['coalesce', ['get', 'size'], 0]],
      },
      paint: { 'text-color': '#1f1d1b' },
    }),
  ] as LayerSpecification[];
}
