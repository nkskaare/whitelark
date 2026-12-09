// How each field layer is drawn on the map. Core only knows fields as values per grid cell (with a scale and unit);
// what a value *means* for drawing lives here, in the map adapter. Most fields are a colour per amount. Some are
// heights: those are compared with the terrain under every pixel instead.
import type { FieldLayerId } from '@snowy/core';

/** Default: the field's colour scale, as one smooth image over the area. */
export type ColourRenderer = { kind: 'colour' };

/**
 * The field is a height above sea level (or, with an upper height, a layer of air between two). Compare it with the terrain (DEM) per pixel: shade terrain above it, and draw
 * the line where the terrain crosses it. Works at any zoom, from the elevation tiles (online or offline pack).
 */
export type TerrainThresholdRenderer = {
  kind: 'terrain-threshold';
  above: string;
  below: string;
  line: string;
  halo: string;
  labels: { above: string; below?: string; line: string };
};

/**
 * Precipitation split into rain and snow on the terrain: per pixel, snow (in the field's scale) where the terrain is
 * above the snow line, rain below, and a line where the terrain crosses the snow line (where it falls).
 */
export type TerrainPhaseRenderer = { kind: 'terrain-phase'; line: string; halo: string };

export type FieldRenderer = ColourRenderer | TerrainThresholdRenderer | TerrainPhaseRenderer;

/** Renderers that draw per pixel against the terrain (the snowy-field tiles), not as one image. */
export const onTerrain = (r: FieldRenderer | undefined) => r?.kind === 'terrain-threshold' || r?.kind === 'terrain-phase';

const COLOUR: ColourRenderer = { kind: 'colour' };

export const FIELD_RENDERERS: Partial<Record<FieldLayerId, FieldRenderer>> = {
  precipTerrain: { kind: 'terrain-phase', line: '#1e1b4b', halo: '#ffffffc0' },
  freezingLevel: {
    kind: 'terrain-threshold',
    above: '#1d4ed84d', // terrain above the freezing level: below 0 °C
    below: '#00000000',
    line: '#000000',
    halo: '#ffffffd0',
    labels: { above: 'Terrain above it: below 0 °C', line: 'Freezing level on the terrain' },
  },
  // A layer of air (base + top, see FieldLayer.upper): terrain inside it is in cloud. Above the top is clear again.
  cloudBase: {
    kind: 'terrain-threshold',
    above: '#4b5563a0', // terrain in cloud: whiteout
    below: '#00000000',
    line: '#000000',
    halo: '#ffffffd0',
    labels: { above: 'Terrain in cloud', line: 'Cloud base and top on the terrain' },
  },
};

export const rendererFor = (id: FieldLayerId): FieldRenderer => FIELD_RENDERERS[id] ?? COLOUR;
