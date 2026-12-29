// How the rock drawn from LiDAR looks (core's `ROCK`, pipeline/packs/build_rock.py, docs/PLAN-rock.md). The tiles hold the
// ink itself, as shapes. Zoom 13 and 14 each have a drawing of their own; closer in, zoom 14's grows with the ground.
import { takesRock, type BasemapProvider } from '@whitelark/core';
import type { LayerSpecification } from 'maplibre-gl';
import type { MapLook } from './looks';

/**
 * Is the drawn rock offered over this map? Only on a development server for now, as its tiles are not on the live
 * bucket; there over imagery too, to check it against the photo.
 */
export const offersRock = (map: BasemapProvider) => import.meta.env.DEV && (takesRock(map) || map.kind === 'satellite');

/** Strokes and contour lines alike, in each look. */
export const ROCK_INK: Record<MapLook, string> = {
  standard: '#3d3833',
  winter: '#3d3833',
  contrast: '#000000',
  night: '#b5aea4',
};

export const rockLayers = (source: string, look: MapLook): LayerSpecification[] => [
  { id: `${source}:hachure`, type: 'fill', source, 'source-layer': 'hachure', paint: { 'fill-color': ROCK_INK[look] } },
];
