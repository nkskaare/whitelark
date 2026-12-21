// A MapLibre style for our `igmi-topo` tiles (build_igmi_map.py): a trial, for looking at next to IGMI's own map.
// Made for reading terrain: contour lines and rock first, a calm ground under them, colour only where it says something.
// No `glyphs`: MapLibre then draws labels with the device's own fonts, so nothing is fetched and they work offline.
const FONT = ['Helvetica Neue', 'Arial', 'sans-serif'];
const BOLD = ['Helvetica Neue Bold', 'Arial Bold', 'sans-serif'];
const by = (...stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
const kind = (...pairs) => ['match', ['get', 'kind'], ...pairs];
const is = (...kinds) => ['in', ['get', 'kind'], ['literal', kinds]];
const onIce = (ice, land) => ['case', ['has', 'ice'], ice, land];
const halo = { 'text-halo-color': 'rgba(255,255,255,0.9)', 'text-halo-width': 1.4 };

export const igmiStyle = (origin) => ({
  version: 8,
  sources: {
    igmi: {
      type: 'vector',
      tiles: [`${origin}/tiles/{z}/{x}/{y}`],
      minzoom: 8,
      maxzoom: 14,
      attribution: '© IGMI, DBSN (ODbL)',
    },
    dem: {
      type: 'raster-dem',
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 14,
      attribution: 'Terrain: Mapzen',
    },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#fbfaf6' } },
    fill('wood', { 'fill-color': by(9, '#a9cf97', 14, '#cbe3be'), 'fill-opacity': 0.95 }),
    fill('ground', {
      'fill-color': kind('rock', '#d9d6d1', 'scree', '#e6e3dd', 'moraine', '#ece9e2', '#ece9e2'),
      'fill-opacity': 0.9,
    }),
    fill('ice', { 'fill-color': kind('snow', '#eef7fc', '#ddeff9') }),
    { id: 'hillshade', type: 'hillshade', source: 'dem', paint: { 'hillshade-exaggeration': 0.35 } },
    line('ice-edge', 'ice', { 'line-color': '#7db6d6', 'line-width': by(10, 0.3, 15, 1) }, { minzoom: 11 }),
    line(
      'contour',
      'contour',
      {
        'line-color': onIce('#5a9cc6', '#b07a46'),
        'line-opacity': by(13, 0.55, 15, 0.8),
        'line-width': by(13, 0.5, 16, 1.1),
      },
      { minzoom: 13, filter: ['!', ['has', 'index']] },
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
        filter: ['!', is('track')],
      },
    ),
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
      source: 'igmi',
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
      layout: { 'text-size': by(11, 10.5, 15, 13), 'text-font': BOLD, 'text-padding': 6 },
      paint: { 'text-color': kind('pass', '#5b4a3a', '#1f1d1b') },
    }),
    label('town', 'place', ['get', 'name'], {
      minzoom: 9,
      filter: is('town'),
      layout: { 'text-size': by(9, 11, 14, 18), 'text-font': BOLD },
      paint: { 'text-color': '#1f1d1b' },
    }),
  ],
});

function fill(layer, paint, more = {}) {
  return { id: layer, type: 'fill', source: 'igmi', 'source-layer': layer, paint, ...more };
}
function line(id, layer, paint, more = {}) {
  return { id, type: 'line', source: 'igmi', 'source-layer': layer, layout: { 'line-join': 'round' }, paint, ...more };
}
function label(id, layer, text, { layout = {}, paint = {}, ...more }) {
  return {
    id,
    type: 'symbol',
    source: 'igmi',
    'source-layer': layer,
    layout: { 'text-field': text, 'text-font': FONT, 'text-max-width': 8, ...layout },
    paint: { ...halo, ...paint },
    ...more,
  };
}
