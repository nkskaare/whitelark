// Moves the camera to a place, at the zoom, tilt and turn it has: for something picked in a list, not on the map.
import type { Map as MlMap } from 'maplibre-gl';
import type { LatLon } from '@whitelark/core';

/**
 * `covered`: how much of the map's left side and foot the app's panels cover (px); the place lands mid-way in the rest.
 * `zoom`: fly there at this zoom (a search result far away), never further out than the map is now.
 */
export function moveTo(m: MlMap, p: LatLon, covered: { left: number; bottom: number }, zoom?: number) {
  const offset: [number, number] = [covered.left / 2, -covered.bottom / 2];
  if (zoom === undefined) m.easeTo({ center: [p.lon, p.lat], offset, duration: 700 });
  else m.flyTo({ center: [p.lon, p.lat], offset, zoom: Math.max(zoom, m.getZoom()), maxDuration: 2500 });
}
