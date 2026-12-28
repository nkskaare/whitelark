// Vector base maps (docs/PLAN-italy-map.md): our own drawing of a tile set, as MapLibre layers. The map's settings that
// MapLibre has only for pictures (opacity, brightness, saturation) are worked into the colours here.
import type { LayerSpecification } from 'maplibre-gl';
import type { MapLook } from './looks';
import { BEV, IGMI, IGN, KARTVERKET, LANTMATERIET, SWISSTOPO, type Paper } from './papers';
import { topo } from './topo';

/** How each vector tile set is drawn, by its name. */
const PAPERS: Record<string, Paper> = {
  'bev-topo-14': BEV,
  'igmi-topo': IGMI,
  'ign-topo': IGN,
  'kartverket-n50': KARTVERKET,
  'lantmateriet-topo': LANTMATERIET,
  'swisstopo-topo': SWISSTOPO,
};

const NAMES_OVER = new Set(Object.entries(PAPERS).flatMap(([id, paper]) => (paper.namesOver ? [id] : [])));

/** As the raster paint properties: opacity 0–1, brightness 0–1, saturation −1 (grey) … 1. `map`: the set of colours. */
export type Look = { opacity: number; brightness: number; saturation: number; map?: MapLook };

/** The colour with the look's saturation and brightness, by the same rule as MapLibre's raster layers. */
function tint(rgb: number[], { brightness, saturation }: Look): number[] {
  const k = saturation > 0 ? 1 - 1 / (1.001 - saturation) : -saturation,
    mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return rgb.map((v) => Math.round(Math.max(0, Math.min(255, v + (mean - v) * k)) * brightness));
}

/** Every `#rrggbb` in a paint value changed (values are colours or expressions of them). */
function recoloured(value: unknown, to: (hex: string) => string): unknown {
  if (Array.isArray(value)) return value.map((v) => recoloured(v, to));
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? to(value) : value;
}

const tinted = (value: unknown, look: Look) =>
  recoloured(
    value,
    (hex) =>
      `rgb(${tint(
        [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
        look,
      ).join(',')})`,
  );

const OPACITY: Partial<Record<LayerSpecification['type'], string[]>> = {
  fill: ['fill-opacity'],
  line: ['line-opacity'],
  circle: ['circle-opacity'],
  symbol: ['text-opacity'],
};

/** An opacity times the look's. Zoom may only stand outermost in an expression, so a curve's own stops are scaled. */
function faded(value: unknown, by: number): unknown {
  if (value === undefined) return by;
  if (typeof value === 'number') return value * by;
  if (Array.isArray(value) && value[0] === 'interpolate')
    return value.map((v, i) => (i > 3 && i % 2 === 0 ? faded(v, by) : v));
  return ['*', value, by];
}

/** A tile set's layers over `source`, their ids starting with it, in the look the map's settings give. */
export function vectorLayers(tileset: string, source: string, look: Look): LayerSpecification[] {
  const paper = PAPERS[tileset];
  if (!paper) throw new Error(`No drawing for the vector tile set ${tileset}`);
  return topo(source, paper, look.map).map((l) => {
    const paint = tinted(Object.entries(l.paint ?? {}).flat(), look) as unknown[],
      out: Record<string, unknown> = {};
    for (let i = 0; i < paint.length; i += 2) out[paint[i] as string] = paint[i + 1];
    for (const p of OPACITY[l.type] ?? []) out[p] = faded(out[p], look.opacity);
    return { ...l, id: `${source}:${l.id}`, paint: out } as LayerSpecification;
  });
}

/** Text of a drawing that belongs to lines not drawn over imagery: contour heights, road numbers, the crosses
 *  of winter trails. */
const OF_LINES = new Set(['contour-label', 'winter-cross', 'road-number']);
const ON_IMAGERY = { text: '#ffffff', water: '#bfe6ff', edge: '#14181c' };

/** Only a tile set's names, heights and signs, to lie over imagery: white with a dark edge, water in light blue. The
 *  signs keep their own white edge. */
export function nameLayers(tileset: string, source: string): LayerSpecification[] {
  const paper = PAPERS[tileset];
  if (!paper) throw new Error(`No drawing for the vector tile set ${tileset}`);
  const light = (value: unknown) =>
    recoloured(value, (hex) => (hex === paper.waterName ? ON_IMAGERY.water : ON_IMAGERY.text));
  return topo(source, paper).flatMap((l) => {
    if ((l.type !== 'symbol' && l.type !== 'circle') || OF_LINES.has(l.id)) return [];
    const paint =
      l.type === 'symbol'
        ? { ...l.paint, 'text-color': light(l.paint?.['text-color']), 'text-halo-color': ON_IMAGERY.edge }
        : {
            ...l.paint,
            'circle-color': light(l.paint?.['circle-color']),
            'circle-stroke-color': ON_IMAGERY.edge,
            'circle-stroke-width': 1,
          };
    return [{ ...l, id: `${source}:${l.id}`, paint } as LayerSpecification];
  });
}

/** Whether a drawing's names, heights and signs lie over the app's hillshade. */
export const namesOver = (tileset: string) => NAMES_OVER.has(tileset);
