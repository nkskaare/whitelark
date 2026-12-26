// Preferences: how the app should work, not how a view looks (so not saved with views). Those that depend on the
// device's screen or power stay on it (localStorage, whitelark.prefs); the search switch is in the item store, to be
// synced. Components subscribe with usePrefs.
import { useSyncExternalStore } from 'react';
import { items } from './store';
import { trackedSetting } from './store/tracked';

/**
 * Sun exposure:
 * - shadows: cast shadows from the terrain, ray-marched towards the sun per pixel (heavy).
 * - light: no ray march; slope facing the sun, sun above the horizon (sunrise to sunset), cloud cover.
 * - auto: light on touch-first devices with few cores, shadows elsewhere.
 */
export type SunModelPref = 'auto' | 'shadows' | 'light';
export type SunModel = Exclude<SunModelPref, 'auto'>;

/**
 * Map detail:
 * - screen: on a sharp screen (2 or 3 device pixels to a point), base maps and the slope layers one level finer, so a
 *   map pixel is a screen pixel: about 4 times the tiles, and the base map's text at half size.
 * - standard: 256 px tiles at their own zoom (the map pixel two or three screen pixels wide): lighter.
 */
export type MapDetailPref = 'screen' | 'standard';

/**
 * Your place on the map (map/userMarker): beacon (a dot, a cone towards where you face) or arrow (the wind direction
 * button's arrow). Not in settings yet: set it from the console with setPrefs.
 */
export type LocationMarkerPref = 'beacon' | 'arrow';

export type Prefs = {
  sunModel: SunModelPref;
  mapDetail: MapDetailPref;
  locationMarker: LocationMarkerPref;
  /** The place search (ui/SearchBar): its button on the right rail and its hotkeys. */
  search: boolean;
};
const DEFAULTS: Prefs = { sunModel: 'auto', mapDetail: 'screen', locationMarker: 'beacon', search: true };
const KEY = 'whitelark.prefs';

const onDevice = ((): Partial<Prefs> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
})();
const savedSearch = trackedSetting(
  items,
  'search',
  (v) => (typeof v === 'boolean' ? v : DEFAULTS.search),
  () => onDevice.search,
);
let prefs: Prefs = { ...DEFAULTS, ...onDevice, search: savedSearch.load() };
const subs = new Set<() => void>();

export const getPrefs = () => prefs;
export function setPrefs(p: Partial<Prefs>) {
  prefs = { ...prefs, ...p };
  localStorage.setItem(KEY, JSON.stringify(prefs));
  savedSearch.save(prefs.search);
  subs.forEach((f) => f());
}
savedSearch.onElsewhere((search) => setPrefs({ search }));
/** Calls `f` after each change; returns the unsubscribe. */
export const subscribePrefs = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const usePrefs = () => useSyncExternalStore(subscribePrefs, getPrefs);

/** What "auto" means on this device. */
export const autoSunModel = (): SunModel =>
  matchMedia('(pointer: coarse)').matches && (navigator.hardwareConcurrency ?? 4) <= 4 ? 'light' : 'shadows';
export const sunModelOf = (p: SunModelPref): SunModel => (p === 'auto' ? autoSunModel() : p);

/** Tiles drawn this many times finer than their own zoom: 2 on a sharp screen with map detail "screen", else 1. */
export const detailScale = (p: Prefs = prefs): 1 | 2 => (p.mapDetail === 'screen' && devicePixelRatio >= 1.5 ? 2 : 1);
