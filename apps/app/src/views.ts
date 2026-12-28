// Saved views: a map + layer combination the user can come back to. In the item store, exportable as JSON.
import { DEFAULT_BASEMAP, SEASONS, type Activity, type Season, type TerrainRule } from '@whitelark/core';
import { mainMap, NEW_VIEW, nextName } from './viewChanges';
import { DEFAULT_OPACITY, type Camera, type LayerOpacity, type LayerToggles } from './map/MapView';
import type { MapLook } from './map/vector/looks';
import type { WindStyle } from './map/wind';
import { items } from './store';
import { trackedList, trackedSetting } from './store/tracked';
import { THEMES, type ThemeId } from './themes';
import type { WeatherGroupId, WeatherLayerId } from './ui/symbols';

/** The model choice that follows the map: the region's preferred model. The only choice for now. */
export const AUTO_MODEL = 'auto';

/** Everything a view sets. Time is not part of it: a view is "how to look", not "when". */
export type ViewState = {
  basemap: string;
  /** The agencies' paper maps where there are any, not our vector maps (docs/PLAN-map-controls.md). */
  paperMaps: boolean;
  /** The topo map's look: a set of colours by name, never the colours themselves. The night theme lays Night over it. */
  mapLook: MapLook;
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
  /** Only those the user gave a heart. Says nothing when signed out. */
  heartedRoutes: boolean;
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
  /** The place the view goes to when picked. Absent: the map stays where it is (docs/PLAN-one-menu.md, I). */
  camera?: Camera;
};

/** A built-in view the user saved over is kept among theirs under its own id. */
export type SavedView = {
  id: string;
  name: string;
  builtin?: boolean;
  /** Changes are saved to it as they are made. */
  autosave?: boolean;
  state: ViewState;
};

/** The avalanche season (November to May): avalanche insight is on by default then. */
export const avalancheSeason = (d = new Date()) => SEASONS.avalanche.includes(d.getMonth() + 1);

export const DEFAULT_STATE: ViewState = {
  basemap: DEFAULT_BASEMAP,
  paperMaps: false,
  mapLook: 'standard',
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
    routes: true,
    terrain3d: true,
  },
  routeKinds: ['ski-tour', 'ski-track'],
  routeMonths: [],
  sharedRoutes: true,
  heartedRoutes: false,
  terrainFilter: [],
  filterMix: false,
  opacity: DEFAULT_OPACITY,
  windStyle: 'arrows',
  wind3d: { on: false, lo: 0, hi: 6000 },
  avalanche: avalancheSeason(),
  history: avalancheSeason(),
};

/** What someone new starts in: a view of their own, not saved until they do (viewChanges.ts, NEW_VIEW). */
export const newView = (saved: SavedView[]): SavedView => ({
  id: NEW_VIEW,
  name: nextName(saved),
  state: complete({}),
});

const L = { ...DEFAULT_STATE.layers, routes: false };
/** The snow's colours stand out on it. */
const GREY_MAP = { ...DEFAULT_OPACITY, saturation: -1 };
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
      opacity: GREY_MAP,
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
      opacity: GREY_MAP,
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

/** Fill in fields added after a view was saved (avalanche insight: by the season, today). Views had a theme once, and a season before `routeMonths`. */
export const complete = ({
  theme: _,
  routeSeason,
  ...s
}: Partial<ViewState> & { theme?: unknown; routeSeason?: Season | null }): ViewState => {
  const map = mainMap(s.basemap ?? DEFAULT_BASEMAP);
  return {
    ...DEFAULT_STATE,
    avalanche: avalancheSeason(),
    ...(routeSeason && { routeMonths: SEASONS[routeSeason] }),
    ...s,
    // Views saved before the history setting: history where insight is on, as the track used to show.
    history: s.history ?? s.avalanche ?? avalancheSeason(),
    basemap: map.basemap,
    // No model to pick for now (docs/PLAN-one-menu.md): one saved in a view follows the map again.
    modelId: AUTO_MODEL,
    // Routes are on for someone new, but not in what was saved before there were any.
    layers: { ...DEFAULT_STATE.layers, ...(s.layers && { routes: false }), ...s.layers },
    opacity: { ...DEFAULT_STATE.opacity, ...s.opacity, ...(map.grey && { saturation: -1 }) },
  };
};

const saved = trackedList<SavedView>(items, 'view', (v) => ({ ...v, state: complete(v.state) }));
export const loadViews = saved.load;
export const saveViews = saved.save;
/** Tells when another tab (or sync) changed the saved views, so that this one shows them too. */
export const onViewsElsewhere = saved.onElsewhere;

/** The theme is a setting of its own, not a view's. It was kept with the current look once. */
const savedTheme = trackedSetting<ThemeId>(
  items,
  'theme',
  (t) => THEMES.find((x) => x.id === t)?.id ?? 'light',
  () => read<{ theme?: ThemeId }>(CURRENT_KEY, {}).theme,
);
export const loadTheme = savedTheme.load;
export const saveTheme = savedTheme.save;
export const onThemeElsewhere = savedTheme.onElsewhere;

/** The state the app was left in, restored on start. */
export const loadCurrent = (): ViewState => complete(read<Partial<ViewState>>(CURRENT_KEY, {}));
export const saveCurrent = (s: ViewState) => localStorage.setItem(CURRENT_KEY, JSON.stringify(s));

const PICKED_KEY = 'whitelark.view',
  DRAFTS_KEY = 'whitelark.view.drafts';
/** The picked view, and the edits other views were left with, unsaved. On this device only. */
export type ViewEdits = { picked?: string; drafts: Record<string, ViewState> };
export const loadViewEdits = (): ViewEdits => ({
  picked: read<string | undefined>(PICKED_KEY, undefined),
  drafts: Object.fromEntries(
    Object.entries(read<Record<string, Partial<ViewState>>>(DRAFTS_KEY, {})).map(([id, s]) => [id, complete(s)]),
  ),
});
export function saveViewEdits({ picked, drafts }: ViewEdits) {
  if (picked) localStorage.setItem(PICKED_KEY, JSON.stringify(picked));
  else localStorage.removeItem(PICKED_KEY);
  localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
}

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
