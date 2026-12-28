import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  levelFor,
  ruleColor,
  ruleName,
  aloftFromValues,
  FIELDS,
  waterOf,
  SNOW_CM_PER_MM,
  phaseEstimator,
  basemap,
  dayOf,
  fieldAt,
  groupOf,
  passesOf,
  photosAlong,
  pointInRing,
  DANGER_WORDS,
  sampleField,
  timeRange,
  timeScale,
  windAt,
  type BBox,
  type WeatherGrid,
  type DailyVariable,
  type ElevationBand,
  type LatLon,
  type RoutePoint,
  type LibraryRoute,
  type Observation,
  type Pass,
  type Route,
  type TileGroup,
  type WeatherVariable,
  forecastDay,
  pick as pickSource,
  sourceInfo,
  heartedRoute,
  libraryGpx,
  openLibraryRoute,
  personRouteAsLibrary,
  sharedAsLibrary,
  isOfficial,
  sharedId,
} from '@whitelark/core';
import { TbCube3dSphere, TbPointFilled, TbRoute, TbSearch, TbSettings, TbWifiOff } from 'react-icons/tb';
import { SheetPages, type SheetPage } from './ui/SheetPages';
import { frameAt, useRadarFrames } from './data/radar';
import { MapView, type ArrowLayer, type Camera, type FieldLayer, type MapControls } from './map/MapView';
import type { MapPick } from './map/nameAt';
import { MapButtons } from './map/MapButtons';
import { startCamera } from './map/startCamera';
import { BaseMapPanel, FeaturesPanel, LookPanel } from './ui/LayerPanel';
import { NearbyRoutes } from './route/NearbyRoutes';
import { RouteList } from './route/RouteList';
import { haveWholeRoute, RouteGone, openRouteQuery, useSharingHere } from './data/routes';
import { rendererFor } from './map/fieldRenderers';
import { ViewBar } from './ui/ViewBar';
import { useViews } from './useViews';
import { AUTO_MODEL, loadCurrent, loadTheme, onThemeElsewhere, saveCurrent, saveTheme, type ViewState } from './views';
import { cacheApiBundleStore, loadSkipped, saveSkipped, type LoadedBundle } from './data/bundleStore';
import {
  ALOFT_COARSEST,
  dailyProductsFor,
  setPackConditions,
  startConditions,
  useAloftInView,
  useCells,
  useCore,
  useDailyInView,
  useManifest,
  useWeatherInView,
  type Cells,
} from './data/conditions';
import { DataPanel } from './DataPanel';
import type { OpenPack } from './data/packStore';
import { packConditionsReader } from './data/packWeather';
import { OfflinePanel } from './OfflinePanel';
import { PointCard, useTerrain } from './PointCard';
import { PointDrawer } from './PointDrawer';
import { NearbyStations, StationCard, StationDrawer, useStationSeries } from './StationCard';
import { useStationLayer, useStations } from './stations';
import { sunSeries, useSky } from './sunHours';
import { useAloft } from './windAloft';
import { AltitudeBand } from './ui/AltitudeBand';
import { useFade } from './ui/useFade';
import { LoadingScreen } from './ui/LoadingScreen';
import { ObservationCard } from './ui/ObservationCard';
import { useWindModel, windServed } from './windModel';
import { DEFAULT_WIND_SETUP, WindModelPanel, type WindSetup } from './ui/WindModelPanel';
import { log } from './log/log';
import { items } from './store';
import { RouteCard } from './route/RouteCard';
import { RoutePhotos, RoutePhotoViewer } from './route/RoutePhotos';
import { changePhoto, removePhotosOf, useRoutePhotos } from './route/photoStore';
import { RouteAvalanche } from './route/RouteAvalanche';
import { RouteDrawer } from './route/RouteDrawer';
import { useRouteTiming } from './route/timing';
import { Footer, footerMode, type FooterMode } from './ui/Footer';
import { useHotkeys } from './ui/hotkeys';
import { Segmented } from './ui/Segmented';
import { SidePanel, type SideTab } from './ui/SidePanel';
import { Rail } from './ui/Rail';
import { Settings, type SettingsTab } from './ui/Settings';
import { hasUnseenNotes } from './releaseNotes';
import { moveTo } from './map/moveTo';
import { SearchBar, type SearchPick } from './ui/SearchBar';
import { useOnline } from './data/search';
import { useSyncing } from './account/syncing';
import { HeartButton } from './account/HeartButton';
import { useHearts } from './account/hearts';
import { getAccount, useAccount } from './account/store';
import { PhotoViewer, type Photos } from './ui/PhotoViewer';
import { sunModelOf, usePrefs } from './prefs';
import { loadRail, onRailElsewhere, saveRail, type RailItem } from './rail';
import { scalesVersion, useScales } from './scales';
import { InfoTip } from './ui/InfoTip';
import { RoutesPanel } from './route/RoutesPanel';
import { RouteKinds, RouteKindsInfo } from './ui/RouteKinds';
import { PersonCard } from './route/PersonCard';
import { ReportForm } from './route/ReportForm';
import { ShareForm } from './route/ShareForm';
import { useOwn, useShared } from './route/shared';
import { useNewBadge } from './route/standing';
import { loadRoutes, newRoute, onRoutesElsewhere, saveRoutes } from './route/store';
import { useRouteProfile } from './route/profile';
import { TimeSlider } from './ui/TimeSlider';
import { AspectRose } from './ui/AspectRose';
import { Legend, type LegendProps } from './ui/Legend';
import {
  FIELD_SYMBOLS,
  OBSERVATION_KINDS,
  OVERLAY_SYMBOLS,
  WEATHER_GROUPS,
  layerGroup,
  isAvalancheFeature,
  isGridField,
  type WeatherGroup,
  type WeatherLayerId,
} from './ui/symbols';
import { Section } from './ui/Section';
import { Guard } from './ui/Broken';
import { tellPackOpen } from './log/diagnostics';
import { Button, ButtonGroup, Chip } from './ui/Button';
import { usePerfOpen } from './perf/open';
import { byTime, getTime, setTime, useTimeLagged, useTimePaced } from './time';
const PerfPanel = lazy(() => import('./perf/PerfPanel'));

const HOUR = 3600e3;
const NO_POINTS: LatLon[] = [];

/** A card of the side panel and what it was about, to go back to. */
type CardStep = {
  tab: 'point' | 'route' | 'obs' | 'station';
  /** For "Back to …". */
  name: string;
  pick?: MapPick;
  stationId?: string;
  obs?: Observation;
};
/** The sun animates in steps of this (when it can draw fast enough). */
const SUN_STEP = 10 * 60e3;
/** The totals strip: these windows on each side of the slider's time. */
// The avalanche forecasts and observations from the conditions service, near where the map opens, asked for now
// rather than after the map is made (the app starts with no offline pack open, so this is never in pack mode).
const START = startCamera().camera.center;
const START_BOX = { south: START[1], north: START[1], west: START[0], east: START[0] };
startConditions(START_BOX);

const STRIP_HOURS = [24, 72, 168];
const STRIP_LABEL: Record<number, string> = { 24: '24 h', 72: '3 d', 168: '7 d' };
const WINDOW_WORDS: Record<number, string> = { 24: '24 h', 72: '3 days', 168: '7 days', 336: '14 days' };

const ago = (iso: string) => {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} d`;
};

function bandText(b: ElevationBand) {
  switch (b.kind) {
    case 'all':
      return 'all elevations';
    case 'above':
      return `> ${b.m} m`;
    case 'below':
      return `< ${b.m} m`;
    case 'between':
      return `${b.lower}–${b.upper} m`;
    case 'outside':
      return `< ${b.lower} m, > ${b.upper} m`;
  }
}

/** Phone-width screen: the legend stays compact so the map keeps its room. */
function useNarrow() {
  const q = useMemo(() => matchMedia('(max-width: 720px)'), []);
  const [narrow, setNarrow] = useState(q.matches);
  useEffect(() => {
    const on = () => setNarrow(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, [q]);
  return narrow;
}

const stored = <T extends string>(key: string, fallback: T) => (localStorage.getItem(key) as T | null) ?? fallback;

/** Does a model's forecast lack a weather layer? */
const lacks = (g: WeatherGrid, id: WeatherLayerId) =>
  isGridField(id) && [FIELDS[id].hourly, FIELDS[id].second?.hourly].some((v) => v && !g.values[v]);

/** The area's bundle with the cells read around a point or route in place of its grids, and the model's grid there. */
function withCells<B extends { weather: WeatherGrid[] }>(
  bundle: B | undefined,
  grid: WeatherGrid | undefined,
  c: Cells | undefined,
  modelId: string,
) {
  if (!bundle || !c?.weather.length) return { bundle, grid };
  return {
    bundle: { ...bundle, weather: c.weather, daily: c.daily },
    grid: c.weather.find((g) => g.model.id === modelId) ?? c.weather[0],
  };
}

export function App() {
  const [loaded, setLoaded] = useState<LoadedBundle>();
  const [error, setError] = useState<string>();
  const [skip, setSkip] = useState(loadSkipped);
  // How the map looks (base map, layers, field): one object, so it can be saved as a view and restored.
  const [look, setLookRaw] = useState<ViewState>(loadCurrent);
  // The terrain filter turned on with no rules starts with one (30–60°, any aspect), so it shows something at once.
  const setLook: typeof setLookRaw = (u) =>
    setLookRaw((l) => {
      const n = typeof u === 'function' ? u(l) : u;
      return n.layers.filter && !l.layers.filter && !n.terrainFilter.length
        ? { ...n, terrainFilter: [{ slope: [30, 60], aspects: [] }] }
        : n;
    });
  const set = (s: Partial<ViewState>) => setLook((l) => ({ ...l, ...s }));
  const { field, windowH } = look;
  const [theme, setTheme] = useState(loadTheme);
  // Avalanche insight off: its layers are off too, while the view keeps its own toggles for when it comes back.
  const insight = look.avalanche;
  const layers = useMemo(
    () => (insight ? look.layers : { ...look.layers, danger: false, observations: false, regions: false }),
    [insight, look.layers],
  );
  // A layer picked: its button remembers it as the option to show next time.
  const setField = (field: WeatherLayerId | null) =>
    setLook((l) => {
      const g = layerGroup(field);
      return { ...l, field, options: g && field ? { ...l.options, [g.id]: field } : l.options };
    });
  const pickGroup = (g: WeatherGroup) =>
    setField(layerGroup(field)?.id === g.id ? null : (look.options[g.id] ?? g.options[0].id));
  /** Amount windows carry a sign for fieldAt: negative is the hours after the time. */
  const signedWindow = look.coming ? -windowH : windowH;
  const scales = useScales();
  // How rain or snow is told apart on the terrain (core/phase.ts): one estimator today, swappable later.
  const estimator = phaseEstimator();
  const dangerBg = (level: number) => scales.danger.stops.find(([v]) => v === level)?.[1] ?? 'var(--soft)';
  const [sideOpen, setSideOpen] = useState(() => stored('whitelark.side', 'open') === 'open');
  const [tab, setTab] = useState<SideTab>('layers');
  // Phone: the side panel's own tab (its tools); the picked thing's tab (`tab`) drives the bottom sheet.
  const [phoneSide, setPhoneSide] = useState<'layers' | 'routes' | 'wind'>('layers');
  // The wind model only where a wind service answers (windModel.ts).
  const [windOn, setWindOn] = useState(false);
  useEffect(() => {
    void windServed().then(setWindOn);
  }, []);
  const [footer, setFooter] = useState<FooterMode>(() => footerMode(localStorage.getItem('whitelark.footer')));
  // Phone: the sheet's page (docs/PLAN-sheet-pages.md). Ids are shared by every kind of pick, so the page stays the
  // same from one pick to the next where the next has it.
  const [sheetPage, setSheetPage] = useState<string>(() => stored<string>('whitelark.sheetPage', 'here'));
  useEffect(() => localStorage.setItem('whitelark.sheetPage', sheetPage), [sheetPage]);
  const [rail, setRail] = useState<RailItem[]>(loadRail);
  const [details, setDetails] = useState(false);
  const [settings, setSettings] = useState<SettingsTab>();
  const [searching, setSearching] = useState(false);
  const online = useOnline();
  const perfOpen = usePerfOpen();
  const [news, setNews] = useState(hasUnseenNotes);
  const openSettings = (t: SettingsTab = 'appearance') => {
    setDetails(false);
    setSettings(t);
  };
  const closeSettings = () => {
    setSettings(undefined);
    setNews(hasUnseenNotes());
  };
  const [routeCursorIdx, setRouteCursorIdx] = useState<number>();
  const narrow = useNarrow();
  // The menu is a tab of the side panel (`menuOpen`: the panel is open on it). L toggles it; closing it folds the panel.
  const sideTab = narrow ? phoneSide : tab;
  const menuOpen = sideOpen && sideTab === 'layers';
  const closeMenu = () => {
    if (menuOpen) setSideOpen(false);
  };
  const toggleMenu = () => {
    if (menuOpen) return setSideOpen(false);
    if (narrow) setPhoneSide('layers');
    else setTab('layers');
    setSideOpen(true);
  };
  // Phone: the open panel minimises the footer, so the sheet doesn't stand out beside it; the footer's size comes back
  // when it closes.
  const footerBeforeMenu = useRef<FooterMode | undefined>(undefined);
  useEffect(() => {
    if (!narrow) return;
    if (sideOpen) {
      if (!footerBeforeMenu.current) {
        footerBeforeMenu.current = footer;
        setFooter('min');
      }
    } else if (footerBeforeMenu.current) {
      setFooter(footerBeforeMenu.current);
      footerBeforeMenu.current = undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sideOpen, narrow]);
  const [camera, setCamera] = useState<Camera & { key: string }>();
  const cameraRef = useRef<() => Camera>(undefined);
  const [liveCamera, setLiveCamera] = useState<Camera>();
  const views = useViews({
    look,
    onLook: setLook,
    onCamera: (c, id) => setCamera({ ...c, key: `${id}/${Date.now()}` }),
    place: () => {
      if (!cameraRef.current) return undefined;
      const { bounds: _, ...c } = cameraRef.current();
      return c;
    },
  });
  const [scaleSlot, setScaleSlot] = useState<HTMLDivElement | null>(null);
  // What the map's own buttons on the right rail work with (map/MapButtons), once the map has made it.
  const [mapCtl, setMapCtl] = useState<MapControls>();
  // The time on the slider lives in a store (time.ts); the app follows it at most ~10 times a second, the map at once.
  const time = useTimeLagged();
  const [playing, setPlaying] = useState(false);
  const [pick, setPick] = useState<MapPick>();
  const [routes, setRoutes] = useState<Route[]>(loadRoutes);
  /** The open route: one of the user's, or a ready-made one of `library` by its id there. */
  const [routeId, setRouteId] = useState<string>();
  const [editing, setEditing] = useState(false);
  /** Ready-made routes under the last tap: with no route open, the list to pick from. */
  const [library, setLibrary] = useState<LibraryRoute[]>();
  /** With no route open: the page of someone who shares routes, and the route it was opened from. */
  const [person, setPerson] = useState<{ id: string; from?: { id: string; library?: LibraryRoute[] } }>();
  /** The open ready-made route with what the user changed (pace, direction), before it is saved. */
  const [draft, setDraft] = useState<Route>();
  /** The open route's sharing form, and the line it would share, drawn instead of the route's own. */
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [sharePreview, setSharePreview] = useState<LatLon[]>();
  /** The open route's points before each change, the last one last: for Undo. */
  const [pointsBefore, setPointsBefore] = useState<LatLon[][]>([]);
  const [obs, setObs] = useState<Observation>();
  /** The cards the open one was reached through, the nearest last: for its Back button (on a computer). */
  const [trail, setTrail] = useState<CardStep[]>([]);
  // Which of the two was opened last: it stays ringed on the map while another tab of the panel is open.
  const [marked, setMarked] = useState<'obs' | 'station'>();
  const [photos, setPhotos] = useState<{ photos: Photos; i: number }>();
  const [pack, setPack] = useState<OpenPack>();
  useEffect(() => tellPackOpen(!!pack), [pack]);
  /** A new offline pack's box, drawn on the map while the offline panel makes one. */
  const [packBox, setPackBox] = useState<BBox>();
  const packBoxOnMap = useMemo(() => packBox && { box: packBox, onChange: setPackBox }, [packBox]);
  const [stationId, setStationId] = useState<string>();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => saveCurrent(look), [look]);
  useEffect(() => saveTheme(theme), [theme]);
  useEffect(() => onThemeElsewhere(setTheme), []);
  useSyncing(online && !pack);
  const hearts = useHearts();
  const shared = useShared(online && !pack);
  const { email } = useAccount();
  const me = useOwn(online && !pack),
    newBadge = useNewBadge(online && !pack);
  const sharingHere = useSharingHere(online && !pack);
  useEffect(() => onRoutesElsewhere(setRoutes), []);
  useEffect(() => saveRoutes(routes), [routes]);
  // A route that is gone, deleted here or elsewhere, takes its photos along. Only one that was here and is no longer saved.
  const routesBefore = useRef(routes);
  useEffect(() => {
    const gone = routesBefore.current.filter((r) => !routes.some((x) => x.id === r.id));
    routesBefore.current = routes;
    for (const { id } of gone)
      if (!items.get('route', id))
        removePhotosOf(id).catch((err) => log.error('the photos of a deleted route stayed', { err }));
  }, [routes]);
  useEffect(() => localStorage.setItem('whitelark.side', sideOpen ? 'open' : 'folded'), [sideOpen]);
  useEffect(() => localStorage.setItem('whitelark.footer', footer), [footer]);
  useEffect(() => onRailElsewhere(setRail), []);
  useEffect(() => saveRail(rail), [rail]);
  /**
   * Show a picked point or route: in the side panel, and its graphs under the timeline. On a phone the card goes into
   * the bottom sheet instead (docs/PLAN-phone-sheet.md), which comes up to show it; the side panel closes.
   */
  const show = (t: SideTab) => {
    setTab(t);
    if (narrow) {
      footerBeforeMenu.current = undefined; // the panel closing must not shrink the sheet back
      setSideOpen(false);
      setFooter('max');
      return;
    }
    setSideOpen(true);
  };
  const savedRoute = routes.find((r) => r.id === routeId);
  // A ready-made route opens in the same card, with nothing saved: its whole line is asked for, and until it is in, the
  // route has its name and facts but no points.
  const ready = savedRoute ? undefined : library?.find((r) => r.id === routeId);
  const whole = useQuery(openRouteQuery(ready));
  const opened = useMemo(
    () => (ready && whole.data ? { whole: whole.data, ...openLibraryRoute(whole.data, ready.id) } : undefined),
    [ready, whole.data],
  );
  const waiting = useMemo(
    () => ready && { ...openLibraryRoute({ ...ready, lines: [] }, ready.id).route, points: [] },
    [ready],
  );
  const route = savedRoute ?? (ready && draft?.id === ready.id ? draft : (opened?.route ?? waiting));
  const routeProfile = useRouteProfile(
    route?.points ?? NO_POINTS,
    // A ready-made route and its saved copy are the same one here, so saving keeps the profile.
    route?.from?.sourceId ? `${route.from.source}/${route.from.sourceId}` : (route?.id ?? ''),
    pack?.manifest.id ?? 'online',
  );
  const photosHere = useRoutePhotos(savedRoute?.id);
  const placedPhotos = useMemo(() => photosAlong(route?.points ?? NO_POINTS, photosHere), [route?.points, photosHere]);
  const photoMarks = useMemo(
    () => placedPhotos.flatMap(({ photo: { id, heading }, at }) => (at ? [{ id, at, heading }] : [])),
    [placedPhotos],
  );
  const photoTicks = placedPhotos.flatMap(({ photo, d }) => (d === undefined ? [] : [{ id: photo.id, d }]));
  /** Opened big; `seen` stays marked on the map after. */
  const [openPhoto, setOpenPhoto] = useState<string>();
  const [seenPhoto, setSeenPhoto] = useState<string>();
  /** The photo that waits for a tap on the map or the profile, to be placed there. */
  const [placing, setPlacing] = useState<string>();
  const placePhoto = (at: LatLon, pass?: number) => {
    if (!savedRoute || !placing) return;
    setPlacing(undefined);
    changePhoto(placing, { at, pass }).catch((err) => log.error('a photo was not moved', { err }));
  };
  /** A finger's width from the line is on it, also where the map is far away. */
  const placeOnMap = (p: LatLon) => {
    const { zoom = 14 } = liveCamera ?? {},
      finger = (24 * 78_271.5 * Math.cos((p.lat * Math.PI) / 180)) / 2 ** zoom;
    const near = passesOf(route?.points ?? [], p).reduce<Pass | undefined>(
      (a, b) => (a && a.off <= b.off ? a : b),
      undefined,
    );
    placePhoto(near && near.off <= finger ? near.at : p);
  };
  const sharedCopy = shared?.find((s) => s.origin === savedRoute?.id || sharedId(s.id) === ready?.id);
  const updateRoute = (r: Route) =>
    savedRoute ? setRoutes((rs) => rs.map((x) => (x.id === r.id ? r : x))) : setDraft(r);
  /** New points for the open route, with the ones before kept for Undo. */
  const changePoints = (points: RoutePoint[]) => {
    if (!route) return;
    setPointsBefore((was) => [...was, route.points]);
    updateRoute({ ...route, points });
  };
  const undoPoints = () => {
    if (!route || !pointsBefore.length) return;
    updateRoute({ ...route, points: pointsBefore[pointsBefore.length - 1] });
    setPointsBefore(pointsBefore.slice(0, -1));
  };
  /** Every way to a route ends here: whatever belonged to the one before is let go. */
  const openRoute = (id: string | undefined, found?: LibraryRoute[], edit = false, by?: typeof person) => {
    setRouteId(id);
    setLibrary(found);
    setPerson(by);
    setEditing(edit);
    setDraft(undefined);
    setPointsBefore([]);
    setSharing(false);
    setReporting(false);
    setOpenPhoto(undefined);
    setSeenPhoto(undefined);
    setPlacing(undefined);
    setCursor(undefined);
    setTrail([]);
  };
  /** The user's copy of a ready-made route, else the route itself. */
  const openId = (r: LibraryRoute) =>
    routes.find((s) => s.from?.source === r.credit.source && s.from.sourceId === r.credit.sourceId)?.id ?? r.id;
  /** A card opened afresh (from the map, search or the rail): only an open route is there to go back to. */
  const startTrail = () => setTrail(route ? [{ tab: 'route', name: route.name }] : []);
  /** A tab of the rail. */
  const pickTab = (t: SideTab) => {
    // The routes' button goes back to what is open there.
    if (t === 'routes' && (route || library || person)) t = 'route';
    if (t === 'route') setTrail([]);
    else startTrail();
    setTab(t);
  };
  /**
   * Phone: a tap on the map first closes what is open over it, as a tap outside a menu does: the side panel, the map
   * menu, or the sheet with a card (down to its line of name and dots). The next tap picks. True when it closed
   * something. Placing the wind model and drawing a route keep their taps; a tap on something on the map (a route,
   * a station, an observation) opens it with the sheet up (`sheet` false).
   */
  const closeOnTap = (sheet = true) => {
    if (!narrow) return false;
    if (sideOpen) {
      setSideOpen(false);
      return true;
    }
    if (sheet && sheetCard && footer !== 'min') {
      setFooter('min');
      return true;
    }
    return false;
  };
  /** `named`: the name or sign tapped. The point card opens for it; a route or the wind gets the exact spot. */
  const onMapTap = (p: LatLon, named?: MapPick) => {
    if (placing) return placeOnMap(p);
    setDetails(false);
    if (sideOpen && sideTab === 'wind')
      return setWindSetup({ ...DEFAULT_WIND_SETUP, ...windSetup, lat: p.lat, lon: p.lon });
    if (route && editing && tab === 'route') {
      closeMenu();
      return changePoints([...route.points, p]);
    }
    if (closeOnTap()) return;
    setPick(named ?? p);
    setStationId(undefined);
    startTrail();
    show('point');
  };

  useEffect(() => {
    saveSkipped(skip);
    cacheApiBundleStore.load('jotunheimen-hemsedal', skip).then(setLoaded, (e) => setError(String(e)));
  }, [skip]);

  // The conditions service: the manifest (latest model runs), the core files near the map and weather tiles in view.
  // Nothing from the network in pack mode; refreshed while the app is in front. A pack built from a box has its own
  // conditions (docs/PLAN-packs.md, step 4): every read answers from it. Set during render, before any query of this
  // render runs (they start in effects).
  const packWeather = pack?.manifest.weather;
  const packConditions = packWeather ? pack!.manifest.id : undefined;
  useMemo(
    () =>
      setPackConditions(
        packConditions ? { id: packConditions, read: packConditionsReader(packConditions) } : undefined,
      ),
    [packConditions],
  );
  /** Conditions from the service, or from the pack open. */
  const conditionsOn = !pack || !!packWeather;
  const manifest = useManifest(!!pack, packConditions);
  const core = useCore(manifest, liveCamera?.bounds ?? START_BOX);

  // Avalanche regions, forecasts and observations of the parts near the map when the core files are in; else the
  // area's.
  const bundle = useMemo(
    () =>
      loaded && core
        ? { ...loaded.bundle, regions: core.regions, forecasts: core.forecasts, observations: core.observations }
        : loaded?.bundle,
    [loaded, core],
  );
  // Auto: the model the registry prefers where the map is (its centre), among the models we have.
  const mapAt = liveCamera ? { lat: liveCamera.center[1], lon: liveCamera.center[0] } : undefined;
  // The models to pick from: the service's (what it builds, any region), then any only the area's bundle has.
  const models = useMemo(() => {
    const out = new Map<string, { id: string; name: string; resolutionKm?: number }>();
    for (const id of Object.keys(manifest?.models ?? {})) {
      if (packWeather && id !== packWeather.model) continue; // a pack holds one model (its aloft model's wind aloft only)
      const s = sourceInfo(id);
      if (s) out.set(id, { id, name: s.name, resolutionKm: s.resolutionKm });
    }
    if (!packWeather) for (const g of bundle?.weather ?? []) if (!out.has(g.model.id)) out.set(g.model.id, g.model);
    return [...out.values()];
  }, [manifest, bundle, packWeather]);
  const autoModel = pickSource('weather', mapAt, (id) => models.some((m) => m.id === id))?.id;
  // A layer that model doesn't have comes from one that does.
  const autoGrid = bundle?.weather.find((g) => g.model.id === autoModel);
  const otherModel =
    field && autoGrid && lacks(autoGrid, field) ? bundle?.weather.find((g) => !lacks(g, field))?.model.id : undefined;
  const modelId = look.modelId === AUTO_MODEL ? (otherModel ?? autoModel ?? models[0]?.id ?? '') : look.modelId;
  const grid = bundle?.weather.find((g) => g.model.id === modelId) ?? bundle?.weather[0];

  // Wind aloft in 3D: over 3D terrain, with the wind direction on.
  const aloftOn = look.wind3d.on && look.layers.arrows && look.layers.terrain3d;
  // Weather tiles in view, for the layers shown: the field's group, wind for arrows, cloud for the sun, wind aloft.
  const tileGroups = useMemo(() => {
    const g = new Set<TileGroup>();
    const hourly = field && isGridField(field) ? FIELDS[field].hourly : undefined;
    if (hourly) g.add(groupOf(hourly));
    if (field && isGridField(field) && FIELDS[field].phase) for (const v of estimator.inputs) g.add(groupOf(v));
    if (layers.arrows) g.add('wind');
    if (field === 'sun') g.add('cloud');
    return [...g].sort();
  }, [field, layers.arrows]);
  const view = liveCamera?.bounds;
  // Tiles follow the model picked whenever the service has it, also one the area's bundle doesn't (ICON-CH).
  const tileModel = manifest?.models[modelId] ? modelId : (grid?.model.id ?? modelId);
  // Wind aloft from the model in use when it has pressure levels; else the region's source for wind aloft (ICON-CH has
  // none: ICON in Switzerland).
  const aloftModel = sourceInfo(tileModel)?.ports.includes('aloft')
    ? tileModel
    : (pickSource('aloft', mapAt, (id) => !!manifest?.models[id])?.id ?? tileModel);
  // Drawn from what is in memory at once, then again once the missing tiles are in (data/conditions.ts).
  const tiles = useWeatherInView(manifest, tileModel, view, tileGroups, conditionsOn);
  const tileGrid = tiles && tiles.grid.model.id === tileModel ? tiles.grid : undefined;

  // Daily history and the snow model in view, for the layer shown (and the wind arrows in the past).
  const dailyProducts = useMemo(() => {
    const vars: DailyVariable[] = [];
    const d = field && isGridField(field) ? FIELDS[field].daily : undefined;
    if (d) vars.push(d);
    if (layers.arrows) vars.push('windDirectionDominant');
    return dailyProductsFor(vars);
  }, [field, layers.arrows]);
  const dailyTiles = useDailyInView(manifest, dailyProducts, view, conditionsOn);
  /** What the map layers read: the area's bundle with the daily tiles in view in place of its own daily grids. */
  const mapBundle = useMemo(() => {
    if (!bundle || !dailyTiles) return bundle;
    const have = new Set(dailyTiles.daily.map((d) => d.product.id));
    return { ...bundle, daily: [...dailyTiles.daily, ...(bundle.daily ?? []).filter((d) => !have.has(d.product.id))] };
  }, [bundle, dailyTiles]);
  /** The tiles where they hold the variable, else the area's grid (while tiles load, or for a layer they lack). */
  const gridFor = (v: WeatherVariable | undefined) => (tileGrid && v && tileGrid.values[v] ? tileGrid : grid);
  const tilesKey = tileGrid ? tiles!.key : bundle?.generatedAt;

  // History off (a setting): the track starts 6 h before now, and the forecast gets the width.
  const range = useMemo(() => {
    if (!bundle) return undefined;
    const r = timeRange(bundle, tileGrid ?? grid);
    return look.history ? r : { ...r, start: Math.max(r.start, Math.min(r.now, r.forecastStart) - 6 * HOUR) };
  }, [bundle, tileGrid?.times[0], tileGrid?.times.length, grid, look.history]);
  /** The time track's scale, and the graphs' under it: with history on, now is in the middle. */
  const track = useMemo(() => range && timeScale(range, look.history), [range, look.history]);
  // tExact may fall between hours (the sun animates in 10-minute steps); everything else reads the hour.
  const tExact = range ? Math.min(range.end, Math.max(range.start, time)) : time;
  const t = Math.floor(tExact / HOUR) * HOUR;

  // The avalanche forecast for the slider's day (nearest day with a forecast).
  const fcDays = useMemo(() => [...new Set(bundle?.forecasts.map(forecastDay))].sort(), [bundle]);
  const day = dayOf(t);
  const fcDay = fcDays.includes(day) ? day : day < fcDays[0] ? fcDays[0] : fcDays[fcDays.length - 1];
  const forecasts = useMemo(
    () => (look.avalanche ? (bundle?.forecasts.filter((f) => forecastDay(f) === fcDay) ?? []) : []),
    [bundle, fcDay, look.avalanche],
  );

  // Weather stations: on the map with the value the weather layer shows, at the slider's hour (or the latest).
  // No stations in pack mode: what they measured would be stale (packs hold the forecasts).
  const stOnline = useStations(!pack && (layers.stations || !!stationId || !!pick), !!pack, t);
  const st = pack ? { list: undefined, latest: undefined, at: undefined, past: stOnline.past } : stOnline; // not the cached list
  const stationsMap = useStationLayer(
    layers.stations ? st.list : undefined,
    st.latest,
    st.at,
    st.past,
    field,
    scales,
    t,
  );
  const station = st.list?.find((s) => s.id === stationId);
  const stationSeries = useStationSeries(station, range);

  const gridField = field && isGridField(field) ? field : undefined;
  const spec = gridField ? FIELDS[gridField] : undefined;
  const scale = spec ? scales[spec.scale] : undefined;
  const fieldGrid = gridFor(spec?.hourly);
  const fieldFor = useMemo(
    () =>
      byTime((tt: number) =>
        mapBundle && gridField ? fieldAt(mapBundle, gridField, fieldGrid, tt, signedWindow, estimator) : undefined,
      ),
    [mapBundle, gridField, fieldGrid, signedWindow],
  );
  const result = fieldFor(t);
  // Weather layers the map draws itself. Precipitation per hour has no forecast before the run: radar there.
  const radarOn = field === 'radar' || (field === 'precip' && !result && t < (range?.forecastStart ?? 0));
  const radar = useRadarFrames(radarOn);
  const radarFrame = radarOn ? frameAt(radar.frames, t) : undefined;
  const sunHour = Math.round(t / HOUR) * HOUR;
  const cloudGrid = gridFor('cloudCover');
  const sunCloud = useMemo(
    () => (bundle && field === 'sun' ? fieldAt(bundle, 'cloud', cloudGrid, sunHour, 1) : undefined),
    [bundle, field, cloudGrid, sunHour],
  );
  const prefs = usePrefs(),
    sunModel = sunModelOf(prefs.sunModel);
  // The graphics card draws the sun (with or without cast shadows) fast enough to move in minutes.
  const sunFine = field === 'sun',
    sunTime = tExact;
  const mapSun =
    field === 'sun'
      ? {
          key: `${sunTime}/${sunModel}/${modelId}/${tilesKey}/${scalesVersion()}`,
          time: sunTime,
          model: sunModel,
          cloud: sunCloud,
        }
      : undefined;

  // Sun through time at one place (the picked point, else the map centre): a strip and hours per day on the timeline.
  const skyAt =
    field === 'sun' ? (pick ?? (liveCamera && { lat: liveCamera.center[1], lon: liveCamera.center[0] })) : undefined;
  const sky = useSky(skyAt && { lat: +skyAt.lat.toFixed(3), lon: +skyAt.lon.toFixed(3) });
  const sunAlong = useMemo(() => {
    const grid = cloudGrid;
    if (!sky || !range || !grid) return undefined;
    const times = grid.times.map((x) => Date.parse(x)),
      cloud = grid.values.cloudCover;
    const cloudAt = (tt: number) => {
      let best = -1,
        dist = Infinity;
      for (let i = 0; i < times.length; i++) {
        const d = Math.abs(times[i] - tt);
        if (d < dist) {
          dist = d;
          best = i;
        }
      }
      return best >= 0 && dist <= 1.5 * HOUR && cloud ? sampleField(grid, cloud[best], sky.lat, sky.lon) : NaN;
    };
    return {
      ...sunSeries(sky, range.start, range.end, scales.sun, cloudAt),
      where: pick ? 'at the picked point' : 'at the map centre',
    };
  }, [sky, range, cloudGrid, scales.sun, !!pick]);

  // The local wind model: a box at a place, fed the forecast wind there at the hour shown (or wind set by hand).
  const [windSetup, setWindSetup] = useState<WindSetup>();
  const { result: windResult, status: windStatus } = useWindModel(
    windSetup && {
      lat: windSetup.lat,
      lon: windSetup.lon,
      sizeKm: windSetup.sizeKm,
      time: t,
      model: modelId,
      stable: windSetup.stable,
      manual: windSetup.manual,
    },
  );

  // The sun animation: while playing, the next 10-minute step comes once the map has drawn this one (never ahead
  // of the tiles), or after 1.5 s if a draw never reports.
  const sunStep = useRef<number | undefined>(undefined);
  const nextSunStep = (drawn: number) => {
    if (!playing || !sunFine || !range || drawn !== sunTime) return;
    clearTimeout(sunStep.current);
    sunStep.current = window.setTimeout(() => {
      const now = Math.min(range.end, Math.max(range.start, getTime()));
      if (now >= range.end) return setPlaying(false);
      setTime(Math.min(range.end, now + SUN_STEP));
    }, 60);
  };
  // When each step began: the fallback counts from there, and play starts at once (this time is drawn already).
  const stepBegan = useRef({ time: NaN, at: 0, playing: false });
  if (stepBegan.current.time !== sunTime || stepBegan.current.playing !== playing)
    stepBegan.current = {
      time: sunTime,
      playing,
      at: playing && !stepBegan.current.playing ? performance.now() - 1400 : performance.now(),
    };
  useEffect(() => {
    if (!playing || !sunFine) return;
    const id = window.setTimeout(
      () => nextSunStep(sunTime),
      Math.max(0, 1500 - (performance.now() - stepBegan.current.at)),
    );
    return () => clearTimeout(id);
  });
  const windGrid = gridFor('windDirection');
  // Turned on, the wind's fine tiles come back from memory a moment after the switch: until then (at most 2 s) the
  // arrows wait instead of showing the coarse grid first, so they fade in once, fine.
  // Read in the render that turns it on (a state set by an effect would come one render late).
  const windSwitch = useRef({ on: layers.arrows, at: 0 });
  if (windSwitch.current.on !== layers.arrows) windSwitch.current = { on: layers.arrows, at: performance.now() };
  const windHeld =
    layers.arrows && performance.now() - windSwitch.current.at < 2000 && !!tileGrid && windGrid !== tileGrid;
  const [, windWaited] = useState(0);
  useEffect(() => {
    if (!windHeld) return;
    const id = window.setTimeout(() => windWaited((n) => n + 1), 2000);
    return () => clearTimeout(id);
  }, [windHeld]);
  const windFor = useMemo(
    () => byTime((tt: number) => (mapBundle ? windAt(mapBundle, windGrid, tt) : undefined)),
    [mapBundle, windGrid],
  );
  const wind = windFor(t);

  // The map's weather layer and wind for a time: the map asks with the exact time (MapAtTime), at once.
  const mapLayersAt = (raw: number) => {
    const tt = Math.floor((range ? Math.min(range.end, Math.max(range.start, raw)) : raw) / HOUR) * HOUR;
    const result = fieldFor(tt),
      wind = windFor(tt);
    const field_: FieldLayer | undefined = result &&
      scale &&
      gridField && {
        key: `${field}/${modelId}/${tt}/${signedWindow}/${result.grid === tileGrid ? tilesKey : bundle?.generatedAt}/${dailyTiles?.key}/${scalesVersion()}`,
        layer: gridField,
        grid: result.grid,
        values: result.values,
        upper: result.upper,
        scale,
        second:
          result.second && spec?.second && spec.hourly
            ? {
                values: result.second,
                scale: scales[spec.second.scale],
                water: waterOf(spec.second.hourly, 1),
                firstWater: waterOf(spec.hourly, 1),
              }
            : undefined,
        phase:
          result.inputs && spec?.phase
            ? {
                inputs: result.inputs,
                estimator,
                time: tt,
                rain: scales[spec.phase.rainScale],
                snowCmPerMm: SNOW_CM_PER_MM,
              }
            : undefined,
      };
    const arrows: ArrowLayer | undefined =
      !wind || windHeld
        ? undefined
        : {
            key: `${modelId}/${wind.kind === 'history' ? dayOf(tt) : tt}/${wind.grid === tileGrid ? tilesKey : bundle?.generatedAt}/${dailyTiles?.key}`,
            ...wind,
          };
    return { field: field_, arrows };
  };

  // Wind aloft from the national tiles when zoomed in to a region or closer (level 0 or 1: coarser cells say little
  // about a mountain); else the area's bundle, inside the area.
  const { view: aloftView, loading: aloftLoading } = useAloftInView(
    manifest,
    aloftModel,
    view,
    conditionsOn && aloftOn,
  );
  const aloftTiles = useMemo(() => {
    const g = aloftView?.grid,
      a = g && aloftFromValues(g);
    return a ? { ...g, aloft: a } : undefined;
  }, [aloftView]);
  const camIn = (() => {
    const cc = liveCamera?.center,
      b = bundle?.area.bbox;
    return !cc || !b || (cc[0] >= b.west && cc[0] <= b.east && cc[1] >= b.south && cc[1] <= b.north);
  })();
  // Offline too, another model's where the one in use has none.
  const aloftGrid = aloftTiles ?? (camIn ? (grid?.aloft ? grid : bundle?.weather.find((g) => g.aloft)) : undefined);
  // The 3D columns stand on the ground arrows' cells, so each ground arrow lifts into its own column.
  const aloft = useAloft(aloftGrid, t, look.wind3d, liveCamera?.bounds, liveCamera?.zoom ?? 8, aloftOn, wind);
  // The altitude slider fades in when wind aloft comes on, and out when it goes.
  const aloftFade = useFade(aloftOn && !!aloftGrid?.aloft);

  // The picked point and the route read every model and the daily values at their own cells from the service, so
  // the cards, their graphs and a route's timing work anywhere; the area's bundle answers in pack mode or offline.
  const pickBox = pick && { south: pick.lat, west: pick.lon, north: pick.lat, east: pick.lon };
  const routeBox = useMemo(() => {
    const ps = route?.points ?? [];
    if (!ps.length) return undefined;
    const lats = ps.map((p) => p.lat),
      lons = ps.map((p) => p.lon);
    return { south: Math.min(...lats), west: Math.min(...lons), north: Math.max(...lats), east: Math.max(...lons) };
  }, [route?.points]);
  const pickRead = useCells(pickBox, manifest, conditionsOn),
    routeRead = useCells(routeBox, manifest, conditionsOn);
  const pickCells = useMemo(() => withCells(bundle, grid, pickRead, modelId), [bundle, grid, pickRead, modelId]);
  const routeCells = useMemo(() => withCells(bundle, grid, routeRead, modelId), [bundle, grid, routeRead, modelId]);
  const terrain = useTerrain(pick, pack?.manifest.id ?? 'online');
  const centre = liveCamera?.center;
  const centreRegion = centre && bundle?.regions.find((r) => pointInRing(centre[0], centre[1], r.polygon));
  const placeInView = centreRegion?.name;
  /** Regions that reach into the map: the forecast list shows these (all of Norway is in the core file). */
  const regionsInView = useMemo(() => {
    const v = liveCamera?.bounds;
    if (!v || !bundle) return undefined;
    return new Set(
      bundle.regions
        .filter(
          (r) =>
            r.polygon.some(([lon, lat]) => lat >= v.south && lat <= v.north && lon >= v.west && lon <= v.east) ||
            pointInRing(centre![0], centre![1], r.polygon),
        )
        .map((r) => r.id),
    );
  }, [bundle, JSON.stringify(liveCamera?.bounds)]);
  const timing = useRouteTiming(route, routeProfile, routeCells.bundle, routeCells.grid, t);
  const setCursor = (i: number | undefined) => {
    setRouteCursorIdx(i);
  };
  // From the profile shown now: a shorter one may not reach the place last touched.
  const cursorPoint = routeCursorIdx === undefined ? undefined : routeProfile?.[routeCursorIdx];
  const routeCursor = useMemo(() => cursorPoint && { lat: cursorPoint.lat, lon: cursorPoint.lon }, [cursorPoint]);

  const pickRegion = pick && bundle?.regions.find((r) => pointInRing(pick.lon, pick.lat, r.polygon));
  // The picked point's avalanche danger, on the footer's one-line row (insight on: `forecasts` is empty when off).
  const pickFc = pickRegion && forecasts.find((f) => f.regionId === pickRegion.id);
  const pickDanger = pickFc && (
    <span
      className="level"
      role="img"
      style={{ background: dangerBg(pickFc.dangerLevel), color: pickFc.dangerLevel === 5 ? '#fff' : '#000' }}
      title={`Avalanche danger at the picked point: ${pickFc.dangerLevel || '–'} (${DANGER_WORDS[pickFc.dangerLevel] ?? DANGER_WORDS[0]}), ${pickFc.regionName}`}
      aria-label={`Avalanche danger ${pickFc.dangerLevel} (${DANGER_WORDS[pickFc.dangerLevel] ?? DANGER_WORDS[0]}) at the picked point`}
    >
      {pickFc.dangerLevel || '–'}
    </span>
  );
  // The picked point's region first, else the one at the map centre; then the rest in view, highest danger first.
  const focusRegion = pickRegion ?? centreRegion;
  const sortedForecasts = forecasts
    .filter((f) => !regionsInView || regionsInView.has(f.regionId) || f.regionId === focusRegion?.id)
    .sort((a, b) =>
      a.regionId === focusRegion?.id ? -1 : b.regionId === focusRegion?.id ? 1 : b.dangerLevel - a.dangerLevel,
    );

  // Desktop hotkeys (list and help text: ui/hotkeys.ts). Before the early returns: hooks run on every render.
  const groupNow = layerGroup(field);
  useHotkeys((e) => {
    if (!range || !track) return false;
    const k = e.key,
      digit = '1234567890'.indexOf(k);
    const toggleLayer = (id: keyof typeof layers) =>
      setLook((l) => ({ ...l, layers: { ...l.layers, [id]: !l.layers[id] } }));
    const hasDrawer = !!pick || !!route;
    if (settings) {
      // The settings dialog has the keyboard: Esc closes it, nothing else reaches the map.
      if (k === 'Escape') {
        setSettings(undefined);
        setNews(hasUnseenNotes());
        return;
      }
      return false;
    }
    if (k === 'Escape') {
      if (details) setDetails(false);
      else if (menuOpen || (sideOpen && sideTab === 'routes')) setSideOpen(false);
      else if (placing) setPlacing(undefined);
      else if (editing && tab === 'route') setEditing(false);
      else if (!narrow && (tab === 'point' || tab === 'route' || tab === 'obs' || tab === 'station')) closeCard();
      else return false;
    } else if (k === ' ') setPlaying(!playing);
    else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      setPlaying(false);
      const dir = k === 'ArrowLeft' ? -1 : 1;
      // From the store, not this render's time: steps faster than the app renders still add up.
      const now = Math.min(range.end, Math.max(range.start, getTime()));
      setTime(e.shiftKey ? track.snap(now + dir * 24 * HOUR) : track.next(now, dir));
    } else if (k === 'n' || k === 'N') {
      setPlaying(false);
      setTime(Math.round(range.now / HOUR) * HOUR);
    } else if (digit >= 0 && digit < WEATHER_GROUPS.length) pickGroup(WEATHER_GROUPS[digit]);
    else if (k === '[' || k === ']') {
      const i = groupNow ? WEATHER_GROUPS.indexOf(groupNow) : -1,
        n = WEATHER_GROUPS.length;
      pickGroup(WEATHER_GROUPS[(i + (k === ']' ? 1 : i < 0 ? 0 : -1) + n) % n]);
    } else if (k === 'w' || k === 'W') toggleLayer('arrows');
    else if (k === 'e' || k === 'E') toggleLayer('filter');
    else if (/^[sadorSADOR]$/.test(k) && (insight || /^[saSA]$/.test(k)))
      toggleLayer(
        ({ s: 'slope', a: 'aspect', d: 'danger', o: 'observations', r: 'regions' } as const)[k.toLowerCase() as 's'],
      );
    else if ((k === 'b' || k === 'B') && bundle && !pack) {
      set({ basemap: basemap(look.basemap).kind === 'topo' ? 'satellite' : 'topo' });
    } else if (k === 't' || k === 'T') toggleLayer('terrain3d');
    else if (k === 'l' || k === 'L') toggleMenu();
    else if (k === 'p' || k === 'P') setSideOpen(!sideOpen);
    else if (k === 'f' || k === 'F') setFooter(footer === 'min' ? 'max' : 'min');
    else if (k === '?' || k === 'h' || k === 'H') openSettings('help');
    else if (k === ',') openSettings();
    else if (k === '/' && prefs.search) setSearching(true);
    else return false;
  });

  // Ctrl/⌘ K, which the hotkeys above leave to the browser: opens search, even from a field.
  useEffect(() => {
    if (!prefs.search) return;
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearching(true);
      }
    };
    addEventListener('keydown', h);
    return () => removeEventListener('keydown', h);
  }, [prefs.search]);

  // Phone: the picked thing's card sits in the bottom sheet; closing it lets the sheet down again.
  const sheetCard = !!(
    narrow &&
    ((tab === 'station' && station) ||
      (tab === 'obs' && obs && insight) ||
      (tab === 'route' && (route || library || person)) ||
      (tab === 'point' && pick))
  );
  const hadCard = useRef(false);
  useEffect(() => {
    if (hadCard.current && !sheetCard) setFooter('min');
    hadCard.current = sheetCard;
  }, [sheetCard]);

  // Every hook above this line: the early returns below would otherwise skip some (React error #300).
  if (error)
    return (
      <div className="panel" style={{ padding: 16 }}>
        Could not load data: {error}. Run <code>pnpm ingest</code>.
      </div>
    );
  // The time slider needs a weather model; a bundle made while every weather source failed has none.
  if (bundle && !bundle.weather.length)
    return (
      <div className="panel" style={{ padding: 16 }}>
        <p>
          No weather forecast came with the data this time
          {bundle.errors.length ? ` (failed: ${bundle.errors.map((e) => e.source).join(', ')})` : ''}. Try again in a
          while.
        </p>
        <Chip onClick={() => location.reload()}>Try again</Chip>
      </div>
    );
  if (!bundle || !grid || !range || !track) return <LoadingScreen />;

  const stale = Date.now() - Date.parse(bundle.generatedAt) > 6 * HOUR;

  const modelName = (id: string) =>
    models.find((m) => m.id === id)?.name ?? bundle.weather.find((g) => g.model.id === id)?.model.name ?? id;
  // Why a layer can't be shown (greyed): no model we have holds it. When only Auto's lacks it, another is used (modelId).
  const missing = (id: WeatherLayerId): string | undefined =>
    bundle.weather.some((g) => !lacks(g, id)) ? undefined : `No forecast here has ${FIELD_SYMBOLS[id].label}`;
  const cc = liveCamera?.center,
    b0 = bundle.area.bbox;
  const inArea = !cc || (cc[0] >= b0.west && cc[0] <= b0.east && cc[1] >= b0.south && cc[1] <= b0.north);
  // Wind aloft comes from the national tiles when zoomed in (levels 3–4), else from the area's bundle inside the area.
  const aloftLevel = manifest && view && !pack ? levelFor(view) : undefined;
  // The national tiles hold the next two days (ALOFT_HOURS).
  const aloftEnds = aloftTiles?.times.length ? Date.parse(aloftTiles.times[aloftTiles.times.length - 1]) : undefined;
  const aloftMissing: string | undefined =
    aloftEnds !== undefined && t > aloftEnds
      ? 'Wind aloft covers the next two days'
      : aloftGrid
        ? undefined
        : aloftLevel !== undefined
          ? aloftLevel > ALOFT_COARSEST
            ? 'Zoom in to a region to see wind aloft'
            : aloftLoading
              ? 'Loading wind aloft…'
              : undefined
          : !inArea
            ? `Wind aloft offline is only in ${bundle.area.name}`
            : 'No forecast here has wind aloft';
  const DangerIcon = OVERLAY_SYMBOLS.danger.icon,
    ObsIcon = OVERLAY_SYMBOLS.observations.icon;

  const openObs = (o: Observation) => {
    setObs(o);
    setMarked('obs');
    startTrail();
    show('obs');
  };
  /** A station opens its card; the point is set to it, so the forecast at its spot loads for the graphs. */
  const openStation = (id: string) => {
    const s = st.list?.find((x) => x.id === id);
    if (!s) return;
    setStationId(s.id);
    setMarked('station');
    setPick(s.position);
    startTrail();
    show('station');
  };
  /** Opened from a "nearby" list: the map goes there too, at the same zoom, clear of the panel and the footer. */
  const goTo = (p: LatLon, zoom?: number) => {
    if (!mapCtl) return;
    // Once the card is in: the footer may have grown for it.
    setTimeout(() => {
      const panel = narrow ? undefined : document.querySelector('.dock.left .dock-body')?.getBoundingClientRect();
      const footerSpace = parseFloat(document.documentElement.style.getPropertyValue('--footer-space')) || 0;
      moveTo(mapCtl.map, p, { left: panel?.right ?? 0, bottom: footerSpace }, zoom);
    }, 80);
  };
  // A search result: as a tap on that spot (the point card), and the map flies there.
  const searchPick = ({ at, zoom }: SearchPick) => {
    setSearching(false);
    setDetails(false);
    if (narrow) setSideOpen(false);
    setPick(at);
    setStationId(undefined);
    startTrail();
    show('point');
    goTo(at, zoom);
  };

  /** The open card, as a step to go back to. */
  const thisCard = (): CardStep | undefined => {
    const at = { pick, stationId, obs };
    if (tab === 'route' && route) return { tab, name: route.name, ...at };
    if (tab === 'station' && station) return { tab, name: station.name, ...at };
    if (tab === 'obs' && obs) return { tab, name: obs.title, ...at };
    if (tab === 'point' && pick) return { tab, name: pick.place?.name ?? 'the point', ...at };
    return undefined;
  };
  /** Opened from inside the open card: that one is where Back goes. After what opens it, which starts a new trail. */
  const fromCard = () => {
    const step = thisCard();
    if (step) setTrail([...trail, step]);
  };
  const backTo = trail[trail.length - 1];
  const back = backTo && {
    label: `Back to ${backTo.name}`,
    onClick: () => {
      setTrail(trail.slice(0, -1));
      setPick(backTo.pick);
      setStationId(backTo.stationId);
      setObs(backTo.obs);
      setMarked(backTo.tab === 'obs' || backTo.tab === 'station' ? backTo.tab : undefined);
      setTab(backTo.tab);
      // The map went to what is being left: it comes back too. A route is too long to have one place.
      const at = backTo.tab === 'obs' ? backTo.obs?.position : backTo.tab === 'route' ? undefined : backTo.pick;
      if (at) goTo(at);
    },
  };
  /**
   * The × of a card: the whole panel folds away, and the map lets go of what was picked. An open route stays on the map
   * unless it is the one closed.
   */
  const closeCard = () => {
    setSideOpen(false);
    setPick(undefined);
    setStationId(undefined);
    setObs(undefined);
    setMarked(undefined);
    if (tab === 'route') openRoute(undefined);
    setTrail([]);
    setCursor(undefined);
    setEditing(false);
    setTab('layers');
  };

  const openNearObs = (o: Observation) => {
    openObs(o);
    fromCard();
    goTo(o.position);
  };
  /** Ready-made routes tapped: as a tap on the open route's line, the card opens with the sheet up. */
  const openLibrary = (found: LibraryRoute[], at: LatLon) => {
    if (sideOpen && sideTab === 'wind') return onMapTap(at);
    setDetails(false);
    if (closeOnTap(false)) return;
    openRoute(found.length === 1 ? openId(found[0]) : undefined, found);
    show('route');
  };
  /** From the point card; that is where Back goes. */
  const openNearRoute = (id: string, found?: LibraryRoute[]) => {
    openRoute(id, found);
    show('route');
    fromCard();
  };
  /** A new one of the user's. */
  const addRoute = (r: Route, edit: boolean) => {
    setRoutes([...routes, r]);
    openRoute(r.id, undefined, edit);
    show('route');
  };
  /** Everything somebody shares; `from`: the open route, to go back to. */
  const openPerson = (id: string, from?: { id: string; library?: LibraryRoute[] }) => {
    openRoute(undefined, undefined, false, { id, from });
    show('route');
  };
  /** One that somebody shared, with its line at hand. */
  const openShared = (r: LibraryRoute) => {
    haveWholeRoute(r);
    openRoute(r.id, [r]);
    show('route');
    goTo(r.lines[0][0]);
  };
  /** A ready-made route becomes one of the user's: only now is anything saved. */
  const saveRoute = (edit = false) => {
    if (!route?.points.length) return;
    const id = crypto.randomUUID();
    setRoutes((rs) => [...rs, { ...route, id }]);
    setRouteId(id);
    setDraft(undefined);
    setEditing(edit);
  };
  const pointTab = tab === 'point' && pick,
    routeTab = tab === 'route' && route,
    personTab = tab === 'route' && !route && person,
    listTab = tab === 'route' && !route && !person && library,
    stationTab = tab === 'station' && station;
  // What the map rings: the open card's observation or station, or the last one opened while another tab shows.
  const shown = tab === 'obs' || tab === 'station' ? tab : tab === 'point' || tab === 'route' ? undefined : marked;
  const selected =
    shown === 'obs'
      ? obs && insight
        ? { ...obs.position, kind: obs.kinds[0] }
        : undefined
      : shown === 'station' && station
        ? { lat: station.position.lat, lon: station.position.lon }
        : undefined;
  const nearStations = (target: LatLon | LatLon[], elevation?: number) =>
    st.list && (
      <NearbyStations
        stations={st.list}
        latest={st.latest}
        target={target}
        elevation={elevation}
        onOpen={(s) => {
          openStation(s.id);
          fromCard();
          goTo(s.position);
        }}
      />
    );
  // On a phone the picked things live in the bottom sheet, so the rail keeps only the panel's own tabs.
  const atStation = station && pick?.lat === station.position.lat && pick.lon === station.position.lon;
  const routesPinned = rail.includes('overlay:routes');
  const available = new Set<SideTab>([
    'layers',
    // Pinned there, or while it is open or something of it is, as with a picked point.
    ...(routesPinned || (sideOpen && sideTab === 'routes') || (!narrow && (route || library || person))
      ? ['routes' as const]
      : []),
    ...(windOn ? ['wind' as const] : []),
    ...(narrow
      ? []
      : [
          // A station's own spot is not a point the user picked: its card has the forecast there.
          ...(pick && !atStation ? ['point' as const] : []),
          ...(obs && insight ? ['obs' as const] : []),
          ...(station ? ['station' as const] : []),
        ]),
  ]);
  const setTimeFromChart = (x: number) => {
    setPlaying(false);
    setTime(x);
  };

  // Pinned weather layers exclude each other: each run of them on the rail is one vertical segmented group. Map
  // features switch on and off on their own.
  const pins: ReactNode[] = [];
  let run: WeatherLayerId[] = [];
  const flush = () => {
    if (!run.length) return;
    const ids = run;
    pins.push(
      <Segmented
        key={`fields:${ids.join(',')}`}
        vertical
        allowNone
        label="Weather layer"
        value={ids.includes(field as WeatherLayerId) ? field : null}
        items={ids.map((id) => {
          const sym = FIELD_SYMBOLS[id];
          return { id, content: <sym.icon />, title: sym.label };
        })}
        onPick={(id) => setField(id)}
      />,
    );
    run = [];
  };
  for (const item of rail) {
    const [kind, id] = item.split(':') as ['field' | 'overlay', string];
    if (kind === 'field') {
      if (FIELD_SYMBOLS[id as WeatherLayerId]) run.push(id as WeatherLayerId);
      continue;
    }
    // Not a switch: its button opens the routes menu, among the tabs.
    if (id === 'routes') continue;
    flush();
    const sym = OVERLAY_SYMBOLS[id as keyof typeof OVERLAY_SYMBOLS];
    if (!sym || (!insight && isAvalancheFeature(id))) continue;
    const on = layers[id as keyof typeof layers];
    pins.push(
      <Button
        icon={sym.icon}
        on={on}
        key={item}
        label={sym.label}
        onClick={() => set({ layers: { ...look.layers, [id]: !on } })}
      />,
    );
  }
  flush();

  /** The routes menu: on a phone in the side panel, while an open route is in the sheet. */
  const showRoutesMenu = () => {
    if (narrow) setPhoneSide('routes');
    else setTab('routes');
    setSideOpen(true);
  };
  const layersBody = (
    <>
      <header>
        <div className="title">
          <h1>
            Whitelark <small title="The avalanche region at the map centre">{placeInView}</small>
          </h1>
          <div className={stale ? 'stamp stale' : 'stamp'}>
            {loaded!.from === 'offline-copy' && <TbWifiOff title="Offline copy" />}
            data {ago(bundle.generatedAt)} old{bundle.errors.length > 0 && ` · ${bundle.errors.length} source errors`}
          </div>
        </div>
        <ViewBar views={views} />
      </header>

      <BaseMapPanel area={view ?? bundle.area.bbox} state={look} onChange={set} packMode={!!pack} />

      <FeaturesPanel
        area={view ?? bundle.area.bbox}
        state={look}
        onChange={set}
        packMode={!!pack}
        onRoutes={showRoutesMenu}
        forecast={
          insight && centreRegion
            ? (() => {
                const f = forecasts.find((x) => x.regionId === centreRegion.id);
                return f && { region: centreRegion.name, problems: f.problems };
              })()
            : undefined
        }
      />

      <Section id="weather" title="Weather layers">
        {/* One weather layer at a time: tap or slide to pick, tap the picked one to turn it off. */}
        <div className="ibar weather-row">
          <Segmented
            className="icons"
            label="Weather layer"
            allowNone
            value={groupNow?.id ?? null}
            items={WEATHER_GROUPS.map((g, i) => ({ id: g.id, content: <g.icon />, title: `${g.label} (${i + 1})` }))}
            onPick={(id) => {
              const g = WEATHER_GROUPS.find((w) => w.id === (id ?? groupNow?.id));
              if (g) pickGroup(g);
            }}
          />
          {/* Not one of them: it shows on top of any. */}
          <Button
            icon={OVERLAY_SYMBOLS.arrows.icon}
            on={layers.arrows}
            label={`${OVERLAY_SYMBOLS.arrows.label} (W). Drawn as ${look.windStyle}: change in settings`}
            onClick={() => set({ layers: { ...look.layers, arrows: !layers.arrows } })}
          />
        </div>
        {groupNow && (groupNow.options.length > 1 || groupNow.id === 'wind') && (
          <div className="seg-row">
            <Segmented
              label={`${groupNow.label}: options`}
              value={field}
              items={groupNow.options.map((o) => {
                const { icon: Icon, label } = FIELD_SYMBOLS[o.id];
                const na = missing(o.id);
                return {
                  id: o.id,
                  na: !!na,
                  content: (
                    <>
                      <Icon size={15} />
                      <span>{o.short}</span>
                    </>
                  ),
                  title: na ?? label,
                };
              })}
              onPick={(id) => {
                if (id && !missing(id)) setField(id);
              }}
            />
            {groupNow.id === 'wind' &&
              (() => {
                // Not one of the options: 3D wind aloft shows on top of whichever wind layer is picked.
                const na = aloftMissing,
                  on = look.wind3d.on;
                return (
                  <ButtonGroup className="fill" label="Wind aloft">
                    <Button
                      on={on}
                      className={na ? 'na' : ''}
                      label={
                        na ??
                        'Wind aloft in 3D: arrows at several altitudes over the 3D terrain, never below the ground, with a slider for the altitude band'
                      }
                      onClick={() => {
                        if (on) return set({ wind3d: { ...look.wind3d, on: false } });
                        if (na) return;
                        set({
                          wind3d: { ...look.wind3d, on: true },
                          layers: { ...look.layers, arrows: true, terrain3d: true },
                        });
                      }}
                    >
                      <TbCube3dSphere />
                      <span>3D aloft</span>
                    </Button>
                  </ButtonGroup>
                );
              })()}
          </div>
        )}
        {groupNow?.id === 'wind' && look.wind3d.on && aloftMissing && <p className="hint">{aloftMissing}</p>}
        {groupNow?.id === 'wind' && look.wind3d.on && !aloftMissing && aloftView && aloftModel !== tileModel && (
          <p className="hint">
            Wind aloft from {modelName(aloftModel)} ({modelName(tileModel)} has none)
          </p>
        )}
        {spec?.kind === 'amount' &&
          (() => {
            // One strip for the totals: left of the dot is before the slider's time, right of it after (like the
            // bracket on the time slider). One tap sets both the direction and the length.
            const what = gridField === 'rain' ? 'Rain' : 'New snow';
            const pick = (h: number, coming: boolean) => set({ windowH: h, coming });
            const cell = (h: number, coming: boolean) => {
              const on = windowH === h && look.coming === coming;
              return (
                <Button
                  key={`${coming}${h}`}
                  on={on}
                  onClick={() => pick(h, coming)}
                  label={`${what}, total over the ${coming ? 'next' : 'last'} ${WINDOW_WORDS[h]}`}
                >
                  {STRIP_LABEL[h]}
                </Button>
              );
            };
            return (
              <>
                <p className="seg-label">Total over</p>
                <ButtonGroup className="fill strip" label="Total over">
                  {[...STRIP_HOURS].reverse().map((h) => cell(h, false))}
                  <span className="mid" title="The time on the slider">
                    <TbPointFilled size={10} />
                  </span>
                  {STRIP_HOURS.map((h) => cell(h, true))}
                </ButtonGroup>
                <p className="seg-cap">
                  ◂ before the time · after ▸ · {what.toLowerCase()} in the {look.coming ? 'next' : 'last'}{' '}
                  {WINDOW_WORDS[windowH] ?? `${windowH} h`}
                </p>
              </>
            );
          })()}
        {field === 'precip' && !radarOn && (
          <p className="hint">
            Snow or rain as the model splits it{' '}
            <InfoTip>
              Snow or rain is the model’s own split at its ground height; high terrain can get snow where the map shows
              rain. “On terrain” splits it on the real terrain.
            </InfoTip>
          </p>
        )}
        {field === 'precipTerrain' && (
          <p className="hint">
            Whitelark’s estimate on the real terrain <InfoTip>{estimator.note}</InfoTip>
          </p>
        )}
        {field === 'uv' && (
          <p className="hint">
            The day’s highest, higher on snow and high up{' '}
            <InfoTip>
              The day’s highest UV index from the model (NOAA GFS, about 25 km), at its own ground, without snow. Snow
              reflects up to about 80 % of UV, and UV rises about 10 % per 1000 m, so on a snowy summit the dose can be
              well above what the map shows. Nothing is drawn under 1.
            </InfoTip>
          </p>
        )}
        {radarOn && (
          <p className="hint">
            {radar.error
              ? `Radar not available: ${radar.error}`
              : radarFrame
                ? `Radar at ${new Date(radarFrame.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. Covers the last 2 hours only.`
                : field === 'precip'
                  ? 'No forecast per hour before the model run, and radar covers only the last 2 hours.'
                  : 'Radar covers the last 2 hours only: move the time slider to now.'}
          </p>
        )}
      </Section>

      {insight && (
        <Section
          id="forecast"
          title={
            <>
              <DangerIcon size={14} /> Avalanche forecast ·{' '}
              {new Date(`${fcDay}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}
            </>
          }
        >
          {sortedForecasts.map((f) => (
            <details key={f.regionId} open={f.regionId === (focusRegion?.id ?? sortedForecasts[0]?.regionId)}>
              <summary>
                <span
                  className="level"
                  style={{ background: dangerBg(f.dangerLevel), color: f.dangerLevel === 5 ? '#fff' : '#000' }}
                >
                  {f.dangerLevel || '–'}
                </span>
                {f.regionName}
              </summary>
              <p>{f.summary}</p>
              {f.problems.map((pr, i) => (
                <div className="problem" key={i}>
                  <AspectRose aspects={pr.aspects} />
                  <div>
                    <b>{pr.label}</b>
                    <div>{bandText(pr.elevation)}</div>
                    <div className="muted">{[pr.trigger, pr.probability, pr.size].filter(Boolean).join(' · ')}</div>
                  </div>
                </div>
              ))}
            </details>
          ))}
        </Section>
      )}

      <LookPanel state={look} onChange={set} packMode={!!pack} />

      <OfflinePanel
        active={pack}
        onUse={setPack}
        view={liveCamera?.bounds}
        basemap={look.basemap}
        models={Object.keys(manifest?.models ?? {})}
        box={packBox}
        onBox={(b) => {
          // On a phone the panel covers the map: fold it away so the box can be drawn; reopen it to download.
          if (b && !packBox && narrow) setSideOpen(false);
          setPackBox(b);
        }}
      />
      <DataPanel index={loaded!.index} skip={skip} kept={loaded!.kept} onChange={setSkip} />
    </>
  );

  /** From an open route, or a list of them, to the menu. */
  const toRoutes =
    look.layers.routes || routesPinned ? { label: 'Back to all routes', onClick: showRoutesMenu } : undefined;
  const routesBody = (
    <RoutesPanel
      kinds={
        look.layers.routes && (
          <Section id="ready-routes" title="Ready-made routes" info={<RouteKindsInfo shared={sharingHere} />}>
            <div className="map-layers">
              {' '}
              <RouteKinds
                kinds={look.routeKinds}
                months={look.routeMonths}
                shared={sharingHere ? look.sharedRoutes : undefined}
                onChange={set}
                packMode={!!pack}
              />
            </div>
          </Section>
        )
      }
      routes={routes}
      activeId={routeId}
      onSelect={(id) => {
        if (id !== routeId) openRoute(id);
        show('route');
      }}
      onAdd={addRoute}
      shared={shared}
      onShared={(s) => openShared(sharedAsLibrary(s, { ...getAccount().profile, id: me?.person }))}
      hearts={hearts}
      online={online && !pack}
      onHeart={(h) => {
        const r = heartedRoute(h);
        openRoute(openId(r), [r]);
        show('route');
        if (h.at) goTo(h.at);
      }}
    />
  );

  const windPanel = (
    <WindModelPanel
      setup={windSetup}
      onSetup={setWindSetup}
      result={windResult}
      status={windStatus}
      pick={pick}
      onCentre={() =>
        liveCamera &&
        setWindSetup({ ...DEFAULT_WIND_SETUP, ...windSetup, lat: liveCamera.center[1], lon: liveCamera.center[0] })
      }
    />
  );
  // With avalanche insight on: the forecast along the open route, and where its slopes meet the day's problems.
  const routeAvalanche =
    insight && routeProfile && timing.along ? (
      <RouteAvalanche profile={routeProfile} along={timing.along} start={timing.start} onCursor={setCursor} />
    ) : undefined;
  // The point and route cards, built once: stacked in the side panel on a computer, or handing their parts to the
  // phone's sheet pages (`pages`, below).
  const routeCard = (r: NonNullable<typeof route>, pages?: React.ComponentProps<typeof RouteCard>['pages']) => (
    <RouteCard
      route={r}
      profile={routeProfile}
      timing={timing}
      onChange={updateRoute}
      onPoints={changePoints}
      onUndo={pointsBefore.length ? undoPoints : undefined}
      unsaved={
        ready && {
          state: opened ? 'ready' : whole.isError ? (whole.error instanceof RouteGone ? 'gone' : 'failed') : 'loading',
          leftOut: opened?.gap ? 'gap' : opened?.rest.length ? 'branches' : undefined,
          gpx: opened && r.points === opened.route.points ? () => libraryGpx(opened.whole) : undefined,
          onSave: () => saveRoute(),
        }
      }
      back={
        person
          ? { label: 'Back to the person’s routes', onClick: () => openPerson(person.id) }
          : library && library.length > 1
            ? { label: 'Back to the routes here', onClick: () => openRoute(undefined, library) }
            : // From the point card's list. An open route is never its own way back.
              backTo && backTo.tab !== 'route'
              ? back
              : toRoutes
      }
      editing={editing}
      onEditing={(on) => {
        setSharing(false);
        setPlacing(undefined);
        if (ready) saveRoute(on);
        else setEditing(on);
      }}
      observations={insight ? bundle.observations : undefined}
      onObservation={openNearObs}
      stations={nearStations(r.points)}
      avalanche={routeAvalanche}
      heart={
        <HeartButton
          route={r}
          at={r.points[0] ?? ready?.lines[0]?.[0]}
          online={online && !pack}
          own={!!ready && !!sharedCopy}
          onSignIn={() => setSettings('account')}
        />
      }
      share={
        // Someone else's is already there, under its own terms.
        sharedCopy || (shared && savedRoute && !r.from && r.points.length > 1)
          ? {
              shared: !!sharedCopy,
              onToggle: () => {
                setEditing(false);
                setSharing(!sharing);
              },
              form: sharing && (
                <ShareForm
                  key={`${r.id}/${sharedCopy?.id}`}
                  route={r}
                  copy={sharedCopy}
                  onPreview={setSharePreview}
                  onClose={() => setSharing(false)}
                />
              ),
            }
          : sharingHere && !email && savedRoute && !r.from && r.points.length > 1
            ? { shared: false, label: 'Share with others: sign in first', onToggle: () => setSettings('account') }
            : undefined
      }
      report={
        ready && !isOfficial(ready.credit) && !sharedCopy && online && !pack
          ? {
              onToggle: () => setReporting(!reporting),
              form: reporting && (
                <ReportForm
                  key={ready.id}
                  route={ready.credit.sourceId}
                  person={
                    ready.credit.authorId
                      ? { id: ready.credit.authorId, tag: ready.credit.author?.replace(/^@/, '') }
                      : undefined
                  }
                  onClose={() => setReporting(false)}
                  onHidden={closeCard}
                />
              ),
            }
          : undefined
      }
      photos={
        savedRoute && r.points.length > 1 ? (
          <RoutePhotos
            key={`photos-${r.id}`}
            route={r.id}
            line={r.points}
            photos={placedPhotos}
            placing={!!placing}
            onOpen={setOpenPhoto}
            onStopPlacing={() => setPlacing(undefined)}
          />
        ) : undefined
      }
      onDelete={() => {
        setRoutes(routes.filter((x) => x.id !== r.id));
        openRoute(undefined);
        setTab(narrow || !look.layers.routes ? 'layers' : 'routes');
      }}
      onPerson={sharingHere ? (id) => openPerson(id, { id: r.id, library }) : undefined}
      onClose={closeCard}
      pages={pages}
    />
  );
  /** A new route from the picked point: in its card's head, on a phone at the end of the time row. */
  const drawHere =
    pointTab && look.layers.routes
      ? () => addRoute({ ...newRoute(routes.length + 1), points: [{ lat: pick.lat, lon: pick.lon }] }, true)
      : undefined;
  const pointCard = (p: NonNullable<typeof pick>, pages?: React.ComponentProps<typeof PointCard>['pages']) => (
    <PointCard
      back={back}
      bundle={pickCells.bundle!}
      grid={pickCells.grid!}
      point={p}
      time={t}
      windowH={signedWindow}
      forecasts={forecasts}
      demKey={pack?.manifest.id ?? 'online'}
      onClose={closeCard}
      observations={insight ? bundle.observations : undefined}
      onObservation={openNearObs}
      stations={nearStations(p, terrain?.elevation)}
      routes={
        look.layers.routes && (
          <NearbyRoutes
            target={p}
            routes={routes}
            kinds={look.routeKinds}
            months={look.routeMonths}
            shared={look.sharedRoutes && sharingHere}
            online={online && !pack}
            onRoute={(r) => openNearRoute(r.id)}
            onReady={(r) => openNearRoute(r.id, [r])}
          />
        )
      }
      onDraw={drawHere}
      terrainFilter={look.layers.filter ? look.terrainFilter : undefined}
      pages={pages}
    />
  );
  const body = stationTab ? (
    <StationCard
      station={station}
      latest={st.latest?.[station.id]}
      time={t}
      windowH={signedWindow}
      bundle={pickCells.bundle!}
      grid={pickCells.grid!}
      demKey={pack?.manifest.id ?? 'online'}
      back={back}
      onClose={closeCard}
    />
  ) : tab === 'obs' && obs && insight ? (
    <ObservationCard obs={obs} onPhoto={(list, i) => setPhotos({ photos: list, i })} back={back} onClose={closeCard} />
  ) : personTab ? (
    <PersonCard
      key={personTab.id}
      id={personTab.id}
      own={personTab.id === me?.person ? me.standing : undefined}
      back={
        personTab.from
          ? {
              label: 'Back to the route',
              onClick: () => openRoute(personTab.from!.id, personTab.from!.library),
            }
          : toRoutes
      }
      onPick={(r, by) => {
        const found = personRouteAsLibrary(r, by);
        openRoute(openId(found), [found], false, { id: by.id });
        goTo(r.at);
      }}
      onClose={closeCard}
    />
  ) : listTab ? (
    <RouteList routes={listTab} back={toRoutes} onPick={(r) => openRoute(openId(r), listTab)} onClose={closeCard} />
  ) : tab === 'wind' ? (
    windPanel
  ) : routeTab ? (
    routeCard(route)
  ) : pointTab ? (
    pointCard(pick)
  ) : tab === 'routes' ? (
    routesBody
  ) : (
    layersBody
  );

  // The graphs under the timeline follow what the side panel shows; otherwise the last picked thing.
  const drawer =
    listTab || personTab ? undefined : station && track && (stationTab || (!pointTab && !routeTab)) ? (
      <StationDrawer
        station={station}
        series={stationSeries}
        grid={pickCells.grid!}
        scale={track}
        onTime={setTimeFromChart}
      />
    ) : routeTab || (!pointTab && route) ? (
      <RouteDrawer
        profile={routeProfile}
        timing={timing}
        marks={!route!.from}
        waiting={route!.points.length > 1 || (!!ready && !whole.isError)}
        cursor={routeCursorIdx}
        onCursor={setCursor}
        photos={photoTicks}
        onPhoto={setOpenPhoto}
        onPlace={placing ? (p) => placePhoto({ lat: p.lat, lon: p.lon }, p.d) : undefined}
      />
    ) : pick ? (
      <PointDrawer
        bundle={pickCells.bundle!}
        grid={pickCells.grid!}
        scale={track}
        point={pick}
        elevation={terrain?.elevation}
        onTime={setTimeFromChart}
      />
    ) : undefined;

  /**
   * Phone: the picked thing as pages in the bottom sheet (ui/SheetPages): what is here, its graphs, the avalanche
   * forecast (insight on), and what is nearby. Only in the big sheet: the small one is the time and the legend.
   */
  const phoneCard = () => {
    const sheet = (pages: (SheetPage | false | undefined | null)[]) => (
      <SheetPages pages={pages.filter((p): p is SheetPage => !!p)} page={sheetPage} onPage={setSheetPage} />
    );
    const graphs = (word: string, label: string): SheetPage | undefined =>
      drawer ? { id: 'graphs', word, label, node: <div className="sheet-graphs">{drawer}</div> } : undefined;
    const nearby = (node: React.ReactNode, label: string): SheetPage | undefined =>
      node ? { id: 'nearby', word: 'Nearby', label, node } : undefined;
    if (stationTab) {
      return sheet([
        {
          id: 'here',
          word: 'Station',
          label: 'The station: its latest values',
          node: body,
        },
        graphs('Graphs', 'Measured, then the forecast, over time'),
        nearby(nearStations(station.position, station.elevation), 'Stations nearby'),
      ]);
    }
    // The avalanche page, with avalanche insight on: the forecast here, or why there is none.
    const avalanche = (node: React.ReactNode, label: string, none: string): SheetPage | false =>
      insight && {
        id: 'avalanche',
        word: 'Avalanche',
        label,
        node: node ?? <p className="hint">{none}</p>,
      };
    if (routeTab) {
      return routeCard(route, (p) =>
        sheet([
          {
            id: 'here',
            word: 'Route',
            label: 'The route: distance, climb, timing, legs',
            node: p.route,
          },
          graphs('Profile', 'The profile along the route, at the hour you pass'),
          avalanche(
            p.avalanche,
            'The avalanche forecast along the route',
            route.points.length > 1 || ready
              ? 'The forecast along the route shows once its profile is worked out.'
              : 'Add two points or more to see the forecast along the route.',
          ),
          nearby(p.nearby, 'Observations and stations along the route'),
        ]),
      );
    }
    if (pointTab) {
      return pointCard(pick, (p) =>
        sheet([
          {
            id: 'here',
            word: 'Here',
            label: 'Here: the ground and the weather at this hour',
            node: p.here,
          },
          graphs('Graphs', 'The weather here over time'),
          avalanche(p.avalanche, 'The avalanche forecast for this slope', 'No avalanche forecast covers this point.'),
          nearby(p.nearby, 'Observations and stations nearby'),
        ]),
      );
    }
    return sheet([{ id: 'here', word: '', label: '', node: body }]);
  };

  const legend: LegendProps = {
    field:
      gridField && scale && spec && !radarOn
        ? {
            id: gridField,
            scale,
            result,
            kind: spec.kind,
            windowH,
            coming: look.coming,
            second: spec.second ? scales[spec.second.scale] : spec.phase && scales[spec.phase.rainScale],
            renderer: rendererFor(gridField),
            phase: spec.phase && estimator,
          }
        : undefined,
    radar: radarOn ? { frame: radarFrame, error: radar.error } : undefined,
    sun:
      field === 'sun'
        ? { scale: scales.sun, time: sunTime, clouds: !!sunCloud, shadows: sunModel === 'shadows' }
        : undefined,
    aspect: scales.aspect,
    windModel:
      windSetup?.show.speed && windResult ? { scale: scales.wind, agl: Math.round(windResult.surface.agl) } : undefined,
    overlays: layers,
    routeKinds: look.routeKinds,
    filterRules: look.terrainFilter.flatMap((r, i) =>
      r.off ? [] : [{ name: ruleName(r, i), color: ruleColor(r, i) }],
    ),
    scales: { slope: scales.slope, danger: scales.danger },
    arrowsKind: wind?.kind,
    windStyle: look.windStyle,
    camera: liveCamera,
    basemapName: pack ? `Offline pack: ${pack.manifest.name}` : basemap(look.basemap).name,
  };

  return (
    <>
      <LoadingScreen done />
      <MapAtTime
        at={mapLayersAt}
        bundle={bundle}
        forecasts={forecasts}
        terrainFilter={look.terrainFilter}
        filterMix={look.filterMix}
        radar={radarFrame}
        sun={mapSun}
        layers={layers}
        basemap={look.basemap}
        names={look.names}
        rock={look.rock}
        opacity={look.opacity}
        camera={camera}
        cameraRef={cameraRef}
        pack={pack}
        packBox={packBoxOnMap}
        windStyle={look.windStyle}
        onToggle3d={() => set({ layers: { ...look.layers, terrain3d: !layers.terrain3d } })}
        scaleSlot={scaleSlot}
        onCameraChange={setLiveCamera}
        // A station has its ring: the pin would cover it.
        pick={shown === 'station' && station ? undefined : pick}
        selected={selected}
        onPick={onMapTap}
        onRouteTap={(p) => {
          // A tap on the open route's line opens its card (while drawing, it adds a point as anywhere else).
          if (editing && tab === 'route') return onMapTap(p);
          setDetails(false);
          if (closeOnTap(false)) return;
          show('route');
        }}
        windModel={windSetup && { result: windResult, show: windSetup.show }}
        aloft={aloft}
        onControls={setMapCtl}
        route={
          route && {
            points: sharePreview ?? route.points,
            profile: sharePreview ? undefined : routeProfile,
            editable: editing && tab === 'route',
            endsOnly: !!route.from,
            libraryId: route.from && `${route.from.source}:${route.from.sourceId}`,
            cursor: routeCursor,
          }
        }
        onRoutePoints={changePoints}
        routePhotos={photoMarks}
        routePhoto={seenPhoto}
        onRoutePhoto={setOpenPhoto}
        placing={!!placing}
        routeKinds={look.routeKinds}
        routeMonths={look.routeMonths}
        sharedRoutes={look.sharedRoutes && sharingHere}
        online={online}
        libraryId={ready?.id}
        onLibraryRoutes={openLibrary}
        onObservation={openObs}
        stations={stationsMap}
        onStation={openStation}
        onSunDrawn={nextSunStep}
      />

      <div className="ui">
        <SidePanel
          open={sideOpen}
          onOpen={setSideOpen}
          tab={sideTab}
          pins={pins}
          available={available}
          onTab={narrow ? (x) => setPhoneSide(x === 'wind' || x === 'routes' ? x : 'layers') : pickTab}
        >
          <Guard part="side panel" resetOn={sideTab}>
            {narrow ? (phoneSide === 'wind' ? windPanel : phoneSide === 'routes' ? routesBody : layersBody) : body}
          </Guard>
        </SidePanel>

        {/* The right rail: settings, then the map's own buttons. The same rail as the side panel's, without a panel. */}
        <Rail
          side="right"
          label="Map"
          hideKey="whitelark.rail.right.hidden"
          buttons={
            <>
              {prefs.search && (
                <Button
                  icon={TbSearch}
                  className="search-btn"
                  on={searching}
                  label="Search places or coordinates (/)"
                  onClick={() => setSearching(!searching)}
                />
              )}
              <Button
                icon={TbSettings}
                className="settings-btn"
                dot={news || newBadge}
                label={`Settings (,)${newBadge ? ': a new badge' : news ? ': new release notes' : ''}`}
                onClick={() => openSettings(newBadge ? 'account' : undefined)}
              />
              {mapCtl && (
                <MapButtons
                  {...mapCtl}
                  terrain3d={layers.terrain3d}
                  onToggle3d={() => set({ layers: { ...look.layers, terrain3d: !layers.terrain3d } })}
                />
              )}
            </>
          }
        />

        {searching && prefs.search && mapCtl && (
          <SearchBar
            offline={!!pack || !online}
            where={() => {
              const m = mapCtl.map,
                c = m.getCenter(),
                b = m.getBounds();
              return {
                near: { lat: c.lat, lon: c.lng },
                view: { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() },
              };
            }}
            onPick={searchPick}
            onClose={() => setSearching(false)}
          />
        )}

        {/* In the map's part of the layout (above the footer), so it moves up and shrinks as the footer grows. */}
        {aloftFade.mounted && (
          <AltitudeBand
            shown={aloftFade.shown}
            lo={look.wind3d.lo}
            hi={look.wind3d.hi}
            onChange={(b) => set({ wind3d: { ...look.wind3d, ...b } })}
          />
        )}

        <Footer
          mode={footer}
          onMode={setFooter}
          drawer={
            sheetCard || !drawer ? undefined : (
              <Guard part="graphs" resetOn={tab}>
                {drawer}
              </Guard>
            )
          }
          card={
            sheetCard
              ? () => (
                  <Guard part="sheet" resetOn={tab}>
                    {phoneCard()}
                  </Guard>
                )
              : undefined
          }
          onlySmall={narrow && !sheetCard}
          slider={(compact) => (
            <TimeSlider
              scale={track}
              fine={sunFine}
              onTime={setTime}
              playing={playing}
              onPlay={setPlaying}
              compact={compact}
              badge={pickDanger}
              action={narrow && drawHere && <Button small icon={TbRoute} label="Draw route" onClick={drawHere} />}
              step={sunFine ? SUN_STEP : undefined}
              paced={sunFine}
              sun={sunAlong}
              windowH={spec?.kind === 'amount' ? signedWindow : undefined}
            />
          )}
          // Phone: the legend is one line at the sheet's foot whatever its size; a tap opens Help with the details.
          legend={
            <Legend
              {...legend}
              minimal={narrow || footer === 'min'}
              scaleSlot={setScaleSlot}
              onDetails={() => openSettings('help')}
            />
          }
        />
      </div>

      {settings && (
        <Guard part="settings" resetOn={settings} onClose={closeSettings}>
          <Settings
            tab={settings}
            onTab={setSettings}
            offline={!!pack || !online}
            onClose={closeSettings}
            theme={theme}
            onTheme={setTheme}
            windStyle={look.windStyle}
            onWindStyle={(windStyle) => set({ windStyle })}
            wind3d={look.wind3d.on}
            onWind3d={(on) => set({ wind3d: { ...look.wind3d, on } })}
            avalanche={look.avalanche}
            onAvalanche={(avalanche) => set(avalanche ? { avalanche, history: true } : { avalanche })}
            history={look.history}
            onHistory={(history) => set({ history })}
            rail={rail}
            onRail={setRail}
            onRoute={(r) => {
              setSettings(undefined);
              openShared(r);
            }}
            onPerson={(id) => {
              setSettings(undefined);
              openPerson(id);
            }}
            legend={legend}
          />
        </Guard>
      )}
      {photos && (
        <Guard part="photos" onClose={() => setPhotos(undefined)}>
          <PhotoViewer photos={photos.photos} start={photos.i} onClose={() => setPhotos(undefined)} />
        </Guard>
      )}
      {openPhoto && savedRoute && placedPhotos.length > 0 && (
        <Guard part="route photos" onClose={() => setOpenPhoto(undefined)}>
          <RoutePhotoViewer
            photos={placedPhotos}
            profile={routeProfile}
            start={openPhoto}
            onShow={setSeenPhoto}
            onPlace={(id) => {
              setOpenPhoto(undefined);
              setEditing(false);
              setPlacing(id);
            }}
            onClose={() => setOpenPhoto(undefined)}
          />
        </Guard>
      )}
      {perfOpen && (
        <Suspense fallback={null}>
          <PerfPanel />
        </Suspense>
      )}
    </>
  );
}

/** The map, following the slider's time as fast as it can draw (useTimePaced); the rest of the app follows later. */
function MapAtTime({
  at,
  ...p
}: Omit<Parameters<typeof MapView>[0], 'field' | 'arrows'> & {
  at: (t: number) => { field?: FieldLayer; arrows?: ArrowLayer };
}) {
  const time = useTimePaced();
  const { field, arrows } = at(time);
  return <MapView {...p} field={field} arrows={arrows} />;
}
