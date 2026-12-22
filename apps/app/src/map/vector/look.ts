// Vector base maps (docs/PLAN-italy-map.md): our own drawing of a tile set, as MapLibre layers. The map's settings that
// MapLibre has only for pictures (opacity, brightness, saturation) are worked into the colours here.
import type { LayerSpecification } from 'maplibre-gl';
import { BEV, IGMI, IGN, LANTMATERIET, type Paper } from './papers';
import { topo } from './topo';

/** How each vector tile set is drawn, by its name. */
const PAPERS: Record<string, Paper> = {
  'bev-topo-14': BEV,
  'igmi-topo': IGMI,
  'ign-topo': IGN,
  'lantmateriet-topo': LANTMATERIET,
};

const NAMES_OVER = new Set(Object.entries(PAPERS).flatMap(([id, paper]) => (paper.namesOver ? [id] : [])));

/** As the raster paint properties: opacity 0–1, brightness 0–1, saturation −1 (grey) … 1. */
export type Look = { opacity: number; brightness: number; saturation: number };

/** The colour with the look's saturation and brightness, by the same rule as MapLibre's raster layers. */
function tint(rgb: number[], { brightness, saturation }: Look): number[] {
  const k = saturation > 0 ? 1 - 1 / (1.001 - saturation) : -saturation,
    mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return rgb.map((v) => Math.round(Math.max(0, Math.min(255, v + (mean - v) * k)) * brightness));
}

/** Every `#rrggbb` in a paint value, tinted (values are colours or expressions of them). */
function tinted(value: unknown, look: Look): unknown {
  if (Array.isArray(value)) return value.map((v) => tinted(v, look));
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return value;
  return `rgb(${tint(
    [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)),
    look,
  ).join(',')})`;
}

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
  return topo(source, paper).map((l) => {
    const paint = tinted(Object.entries(l.paint ?? {}).flat(), look) as unknown[],
      out: Record<string, unknown> = {};
    for (let i = 0; i < paint.length; i += 2) out[paint[i] as string] = paint[i + 1];
    for (const p of OPACITY[l.type] ?? []) out[p] = faded(out[p], look.opacity);
    return { ...l, id: `${source}:${l.id}`, paint: out } as LayerSpecification;
  });
}

/** Whether a drawing's names, heights and signs lie over the app's hillshade. */
export const namesOver = (tileset: string) => NAMES_OVER.has(tileset);
