// The user's place on the map, in place of MapLibre's blue dot, in the theme's accent (--accent, so it changes with
// the theme), with the area the position is good to (the accuracy circle). Two looks (prefs.locationMarker):
// - beacon: a dot, and when the device has a compass (or moves) a cone towards where it faces;
// - arrow: the wind direction button's arrow (TbNavigation), solid with a hole at the spot, pointing where it faces; the dot when there is
//   no direction.
// The dot stands up to the screen; the cone, the arrow and the accuracy circle lie flat on the map (pitch and turn
// with it). MapLibre's GeolocateControl still does the watching and following; this listens to its events.
import * as maplibregl from 'maplibre-gl';
import type { GeolocateControl, Map as MlMap } from 'maplibre-gl';
import { getPrefs, subscribePrefs } from '../prefs';
import { watchHeading } from './heading';
import './userMarker.css';

/** The control's watch state (MapLibre keeps it private): OFF, WAITING_ACTIVE, ACTIVE_LOCK, BACKGROUND, …_ERROR. */
export const watchState = (geo: GeolocateControl) => (geo as unknown as { _watchState?: string })._watchState ?? 'OFF';

/** The beacon's cone, pointing up (north before MapLibre turns it): accent fading out from the spot. */
const CONE =
  '<svg viewBox="-50 -50 100 100" aria-hidden="true"><defs>' +
  '<radialGradient id="user-cone" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="50">' +
  '<stop offset="0.1" stop-color="var(--accent)" stop-opacity="0.9"/><stop offset="0.6" stop-color="var(--accent)" stop-opacity="0.45"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/>' +
  '</radialGradient></defs><path d="M0 0 L-24 -46 A52 52 0 0 1 24 -46 Z" fill="url(#user-cone)"/></svg>';

/** The arrow, pointing up: the wind direction button's shape (TbNavigation, a notched tail), solid,
 * a small hole towards its back marking the spot (the origin, which it turns about). */
const ARROW =
  '<svg viewBox="-32 -32 64 64" aria-hidden="true"><path class="fill" d="M0 -16 L11.5 10 L0 6.4 L-11.5 10Z"' +
  ' stroke="var(--bg)" stroke-width="2" stroke-linejoin="round" paint-order="stroke"/><circle r="1.8" fill="var(--bg)"/></svg>';

export function attachUserMarker(map: MlMap, geo: GeolocateControl): () => void {
  // Three markers: the dot stands up to the screen (round however the map is tilted); the heading (cone or arrow)
  // and the accuracy circle lie flat on the ground, the heading turned from north.
  const el = document.createElement('div');
  el.className = 'user-loc';
  el.innerHTML = '<i class="user-dot"></i>';
  const coneEl = document.createElement('div');
  let shown: string | undefined;
  const look = () => {
    const kind = getPrefs().locationMarker;
    if (kind === shown) return;
    shown = kind;
    coneEl.className = `user-cone ${kind}`; // keeps facing and stale: set again by face() and onPosition / onError
    coneEl.innerHTML = kind === 'arrow' ? ARROW : CONE;
    face(heading);
  };
  const acc = document.createElement('div');
  acc.className = 'user-acc';
  const dot = new maplibregl.Marker({ element: el });
  const cone = new maplibregl.Marker({ element: coneEl, pitchAlignment: 'map', rotationAlignment: 'map' });
  const circle = new maplibregl.Marker({ element: acc, pitchAlignment: 'map', rotationAlignment: 'map' });
  const all = [circle, cone, dot]; // added in this order: the dot on top

  let at: maplibregl.LngLat | undefined,
    accuracy = 0,
    compass: number | undefined,
    stopCompass: (() => void) | undefined;
  let heading: number | undefined,
    stale = false;
  const size = () => {
    if (!at) return;
    const p = map.project(at),
      q = map.unproject([p.x + 100, p.y]);
    const px = (2 * accuracy) / (at.distanceTo(q) / 100);
    acc.style.width = acc.style.height = `${Math.min(px, 4000).toFixed(1)}px`;
    acc.style.display = px < 18 ? 'none' : ''; // smaller than the dot: nothing to show
  };
  function face(deg: number | undefined) {
    heading = deg;
    coneEl.classList.toggle('facing', deg !== undefined);
    coneEl.classList.toggle('stale', stale);
    // The arrow marks the spot itself: no dot under it.
    el.classList.toggle('covered', deg !== undefined && shown === 'arrow');
    if (deg !== undefined) cone.setRotation(deg);
  }
  const onPosition = (e: { coords: GeolocationCoordinates }) => {
    at = new maplibregl.LngLat(e.coords.longitude, e.coords.latitude);
    accuracy = e.coords.accuracy;
    for (const mk of all) mk.setLngLat(at).addTo(map);
    stale = false;
    el.classList.remove('stale');
    coneEl.classList.remove('stale');
    size();
    // No compass: the way the device moves, when it moves (walking pace and up).
    if (compass === undefined) {
      const h = e.coords.heading,
        v = e.coords.speed;
      face(h != null && Number.isFinite(h) && (v ?? 0) > 1 ? h : undefined);
    }
  };
  const onState = () => {
    const w = watchState(geo);
    if (w === 'OFF') {
      for (const mk of all) mk.remove();
      at = undefined;
      stopCompass?.();
      stopCompass = undefined;
      compass = undefined;
      face(undefined);
    } else if (!stopCompass) {
      stopCompass = watchHeading((deg) => {
        compass = deg;
        face(deg);
      });
    }
  };
  const onError = () => {
    stale = true;
    el.classList.add('stale');
    coneEl.classList.add('stale');
    onState();
  };
  look();
  const unsubscribe = subscribePrefs(look);

  geo.on('geolocate', onPosition);
  geo.on('trackuserlocationstart', onState);
  geo.on('trackuserlocationend', onState);
  geo.on('error', onError);
  map.on('zoom', size);
  map.on('pitch', size);
  return () => {
    geo.off('geolocate', onPosition);
    geo.off('trackuserlocationstart', onState);
    geo.off('trackuserlocationend', onState);
    geo.off('error', onError);
    map.off('zoom', size);
    map.off('pitch', size);
    stopCompass?.();
    unsubscribe();
    for (const mk of all) mk.remove();
  };
}
