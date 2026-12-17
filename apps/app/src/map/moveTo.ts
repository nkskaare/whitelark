// Moves the camera to a place, at the zoom, tilt and turn it has: for something picked in a list, not on the map.
import type { Map as MlMap } from 'maplibre-gl';
import type { LatLon } from '@whitelark/core';

/** `covered`: how much of the map's left side and foot the app's panels cover (px); the place lands mid-way in the rest. */
export function moveTo(m: MlMap, p: LatLon, covered: { left: number; bottom: number }) {
  m.easeTo({ center: [p.lon, p.lat], offset: [covered.left / 2, -covered.bottom / 2], duration: 700 });
}
