// The name or sign under a tap, on the maps we draw ourselves and over imagery (vector/topo.ts): what it is and where,
// from the tile's own data, so nothing is looked up.
import type { LatLon } from '@whitelark/core';
import type { Map as MlMap, MapGeoJSONFeature, Point } from 'maplibre-gl';
import { SIGNS } from './vector/signs';

export type NamedPlace = {
  /** Its name, or what the sign means where it has none ("Spring"). */
  name: string;
  /** What it is, in the app's words, where the tiles say so and the name isn't that already. */
  kind?: string;
  /** Its height on the map, metres. */
  heightM?: number;
};

/** A picked point, with the place tapped there. */
export type MapPick = LatLon & { place?: NamedPlace };

const KIND: Record<string, string> = {
  peak: 'Peak',
  pass: 'Pass',
  town: 'Town',
  village: 'Village',
  hamlet: 'Hamlet',
  lake: 'Lake',
  river: 'River or stream',
  ice: 'Glacier',
  marsh: 'Bog',
};
/** Named ground without a kind of its own: by the tiles' layer. */
const LAYER: Record<string, string> = { ice: 'Glacier', stream: 'River or stream' };
/** Kinds at one spot, where the pick goes. The others name an area: there the tapped spot is the better one. */
const SPOTS = new Set(['peak', 'pass', 'town', 'village', 'hamlet']);

/** How far from a sign or a summit's dot a tap still finds it (px): about a finger. */
const REACH = 10;

function placeOf(f: MapGeoJSONFeature, tapped: LatLon): MapPick | undefined {
  const { name, kind, ele } = f.properties as { name?: string; kind?: string; ele?: string | number },
    stop = f.sourceLayer === 'stop',
    word = stop ? SIGNS[kind ?? '']?.label : (KIND[kind ?? ''] ?? LAYER[f.sourceLayer ?? '']),
    // A sign says what it is without a name; other things without one (a spot height, a contour line) aren't places.
    title = name || (stop ? word : undefined);
  if (!title) return undefined;
  const heightM = ele === undefined || ele === '' ? NaN : Number(ele),
    at =
      f.geometry.type === 'Point' && (stop || SPOTS.has(kind ?? ''))
        ? { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }
        : tapped;
  return {
    ...at,
    place: {
      name: title,
      ...(word && word !== title && { kind: word }),
      ...(Number.isFinite(heightM) && { heightM }),
    },
  };
}

/** What is named under a point of the screen: the text or sign itself, else the nearest one within a finger's reach. */
export function nameAt(m: MlMap, layers: string[], point: Point, tapped: LatLon, reach = REACH): MapPick | undefined {
  if (!layers.length) return undefined;
  for (const f of m.queryRenderedFeatures(point, { layers })) {
    const p = placeOf(f, tapped);
    if (p) return p;
  }
  if (!reach) return undefined;
  const { x, y } = point;
  let best: MapPick | undefined,
    least = Infinity;
  for (const f of m.queryRenderedFeatures(
    [
      [x - reach, y - reach],
      [x + reach, y + reach],
    ],
    { layers },
  )) {
    const p = placeOf(f, tapped);
    if (!p) continue;
    const d = m.project([p.lon, p.lat]).dist(point);
    if (d < least) [best, least] = [p, d];
  }
  return best;
}
