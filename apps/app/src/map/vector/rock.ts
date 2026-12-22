// How the rock drawn from LiDAR looks (core's `ROCK`, pipeline/packs/build_rock.py, docs/PLAN-rock.md): pen strokes in
// eight thicknesses (`w`), thin in the light, thick in the shade and along gullies. Every zoom's tiles hold a drawing of
// their own, its strokes about 4 pixels apart.
import { takesRock, type BasemapProvider } from '@whitelark/core';
import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl';

/**
 * Is the drawn rock offered over this map? Only on a development server for now, as its tiles are not on the live
 * bucket; there over imagery too, to check it against the photo.
 */
export const offersRock = (map: BasemapProvider) => import.meta.env.DEV && (takesRock(map) || map.kind === 'satellite');

const INK = '#3d3833';
/** The strokes' width in pixels, by thickness, as the tiles of a zoom come in. */
const WIDTHS = [0.4, 0.6, 0.85, 1.15, 1.45, 1.8, 2.3, 2.9];
const widths = (k: number) => [
  'match',
  ['get', 'w'],
  ...WIDTHS.slice(0, -1).flatMap((w, i) => [i + 1, w * k]),
  WIDTHS.at(-1)! * k,
];

export function rockLayers(source: string): LayerSpecification[] {
  // The strokes grow with the ground until the next zoom's finer drawing takes over; past the last (16) they go on.
  const steps = [13, 14, 15].flatMap((z) => [z, widths(1), z + 0.999, widths(1.8)]);
  return [
    {
      id: `${source}:stroke`,
      type: 'line',
      source,
      'source-layer': 'stroke',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': INK,
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          ...steps,
          16,
          widths(1),
          18,
          widths(3.4),
        ] as unknown as ExpressionSpecification,
      },
    },
  ];
}
