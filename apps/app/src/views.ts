// Saved views: a map + layer combination the user can come back to. In the item store, exportable as JSON.
import {
  DEFAULT_BASEMAP,
  RENAMED_BASEMAPS,
  SEASONS,
  type Activity,
  type Season,
  type TerrainRule,
} from '@whitelark/core';
import { DEFAULT_OPACITY, type Camera, type LayerOpacity, type LayerToggles } from './map/MapView';
import type { WindStyle } from './map/wind';
import { items } from './store';
import { trackedList, trackedSetting } from './store/tracked';
import { THEMES, type ThemeId } from './themes';
import type { WeatherGroupId, WeatherLayerId } from './ui/symbols';

/** The model choice that follows the map: the region's preferred model. Saved views with a model keep theirs. */
export const AUTO_MODEL = 'auto';

/** Everything a view sets. Time is not part of it: a view is "how to look", not "when". */
export type ViewState = {
  basemap: string;
  /** Names, heights and signs over imagery, where we draw the country's map ourselves. */
  names: boolean;
  /** Rock drawn from LiDAR terrain, over the map close in, where we have it (docs/PLAN-rock.md). */
  rock: boolean;
  /** The weather layer shown (one at a time). */
  field: WeatherLayerId | null;
  windowH: number;
  /** Amounts (new snow, rain) over the hours after the time instead of before it. */
  coming: boolean;
  /** The option each weather button picked last. */
  options: Partial<Record<WeatherGroupId, WeatherLayerId>>;
  /** A model's id, or 'auto': the best model where the map is (the source registry, packages/core/src/sources.ts). */
  modelId: string;
  layers: LayerToggles;
  /** Which ready-made routes show when layers.routes is on. */
  routeKinds: Activity[];
  /** Only the ready-made routes good in one of these months (1–12, in order); none: of any month. */
  routeMonths: number[];
  /** Routes other users share among them, where the server has them (docs/PLAN-sharing.md). */
  sharedRoutes: boolean;
  opacity: LayerOpacity;
  /** How wind direction is drawn when the wind layer is on. */
  windStyle: WindStyle;
  /** Wind aloft as 3D arrows, between lo and hi metres above sea level. */
  wind3d: { on: boolean; lo: number; hi: number };
  /** Avalanche insight: forecast, danger on slopes, observations, snow profiles. Off for summer activities. */
  avalanche: boolean;
  /** Weather history on the time track (the days behind now). Off: the track starts 6 h before now. Insight turns it on. */
  history: boolean;
  /** The terrain filter's rules (shown when layers.filter is on; docs/PLAN-terrain-filter.md). */
  terrainFilter: TerrainRule[];
  /** Where terrain filter rules overlap: false, the higher rule's colour; true, their colours mixed. */
  filterMix: boolean;
  theme: ThemeId;
  /** Absent: the view keeps the current camera (built-in views work anywhere). */
  camera?: Camera;
};

export type SavedView = { id: string; name: string; builtin?: boolean; state: ViewState };

/** The avalanche season (November to May): avalanche insight is on by default then. */
export const avalancheSeason = (d = new Date()) => SEASONS.avalanche.includes(d.getMonth() + 1);

export const DEFAULT_STATE: ViewState = {
  basemap: DEFAULT_BASEMAP,
  names: false,
  rock: false,
  field: 'wind',
  windowH: 72,
  coming: false,
  options: {},
  modelId: AUTO_MODEL,
  layers: {
    slope: false,
    aspect: false,
    danger: true,
    filter: false,
    arrows: true,
    observations: true,
    stations: true,
    regions: true,
    routes: false,
    terrain3d: true,
  },
  routeKinds: ['ski-tour', 'snowshoe'],
  routeMonths: [],
  sharedRoutes: true,
  terrainFilter: [],
  filterMix: false,
  opacity: DEFAULT_OPACITY,
  windStyle: 'arrows',
  wind3d: { on: false, lo: 0, hi: 6000 },
  avalanche: avalancheSeason(),
  history: avalancheSeason(),
  theme: 'light',
};

const L = DEFAULT_STATE.layers;
export const BUILTIN_VIEWS: SavedView[] = [
  {
    id: 'touring',
    name: 'Touring',
    builtin: true,
    state: {
      ...DEFAULT_STATE,
      avalanche: true,
      field: null,
      layers: { ...L, slope: true, danger: true, arrows: false, routes: true },
      opacity: { ...DEFAULT_OPACITY, danger: 0.8 },
    },
  },
  {
    id: 'trail-running',
    name: 'Trail running',
    builtin: true,
    state: {
      ...DEFAULT_STATE,
      avalanche: false,
      basemap: 'topo',
      field: 'temperature',
      windStyle: 'arrows',
      layers: { ...L, slope: true, danger: false, arrows: true, observations: false, regions: false, routes: true },
      routeKinds: ['hike'],
    },
  },
  {
    id: 'wind-loading',
    name: 'Wind loading',
    builtin: true,
    state: {
      ...DEFAULT_STATE,
      avalanche: true,
      basemap: 'satellite',
      field: 'wind',
      windStyle: 'particles',
      layers: { ...L, danger: false, arrows: true, observations: false },
      opacity: { ...DEFAULT_OPACITY, weather: 0.8 },
    },
  },
  {
    id: 'snow',
    name: 'Snow',
    builtin: true,
    state: {
      ...DEFAULT_STATE,
      avalanche: true,
      basemap: 'grey',
      field: 'snowDepth',
      layers: { ...L, danger: false, arrows: false },
    },
  },
  {
    id: 'new-snow',
    name: 'New snow',
    builtin: true,
    state: {
      ...DEFAULT_STATE,
      avalanche: true,
      basemap: 'grey',
      field: 'snow',
      windowH: 72,
      layers: { ...L, danger: false, arrows: true },
    },
  },
];

const CURRENT_KEY = 'whitelark.current';

const read = <T>(key: string, fallback: T): T => {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};

/** Fill in fields added after a view was saved (avalanche insight: by the season, today). */
export const complete = ({
  routeSeason, // what views had before `routeMonths`
  ...s
}: Partial<ViewState> & { routeSeason?: Season | null }): ViewState => ({
  ...DEFAULT_STATE,
  avalanche: avalancheSeason(),
  ...(routeSeason && { routeMonths: SEASONS[routeSeason] }),
  ...s,
  // Views saved before the history setting: history where insight is on, as the track used to show.
  history: s.history ?? s.avalanche ?? avalancheSeason(),
  basemap: (s.basemap && RENAMED_BASEMAPS[s.basemap]) ?? s.basemap ?? DEFAULT_STATE.basemap,
  layers: { ...DEFAULT_STATE.layers, ...s.layers },
  opacity: { ...DEFAULT_STATE.opacity, ...s.opacity },
});

const saved = trackedList<SavedView>(items, 'view', (v) => ({ ...v, state: complete(v.state) }));
export const loadViews = saved.load;
export const saveViews = saved.save;
/** Tells when another tab (or sync) changed the saved views, so that this one shows them too. */
export const onViewsElsewhere = saved.onElsewhere;

/** The theme in use is a setting of its own as well as part of the current look: it is synced, the rest isn't. */
const savedTheme = trackedSetting<ThemeId>(
  items,
  'theme',
  (t) => THEMES.find((x) => x.id === t)?.id ?? DEFAULT_STATE.theme,
  () => read<Partial<ViewState>>(CURRENT_KEY, {}).theme,
);
export const saveTheme = savedTheme.save;
export const onThemeElsewhere = savedTheme.onElsewhere;

/** The state the app was left in, restored on start. */
export const loadCurrent = (): ViewState => ({
  ...complete(read<Partial<ViewState>>(CURRENT_KEY, {})),
  theme: savedTheme.load(),
});
export const saveCurrent = (s: ViewState) => localStorage.setItem(CURRENT_KEY, JSON.stringify(s));

export const sameLook = (a: ViewState, b: ViewState) => {
  const { camera: _a, ...x } = a,
    { camera: _b, ...y } = b;
  return JSON.stringify(x) === JSON.stringify(y);
};

export function exportViews(views: SavedView[]) {
  const blob = new Blob([JSON.stringify({ app: 'whitelark', kind: 'views', version: 1, views }, null, 2)], {
    type: 'application/json',
  });
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob),
    download: 'whitelark-views.json',
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function importViews(file: File): Promise<SavedView[]> {
  const data = JSON.parse(await file.text());
  const list: SavedView[] = Array.isArray(data) ? data : data.views;
  if (!Array.isArray(list)) throw new Error('not a views file');
  return list
    .filter((v) => v && typeof v.name === 'string' && v.state)
    .map((v) => ({ id: crypto.randomUUID(), name: v.name, state: complete(v.state) }));
}
