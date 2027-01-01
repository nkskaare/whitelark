// The only React component that knows about MapLibre. It takes plain domain data as props.
// Replacing the map engine means rewriting this folder, not the app.
import { PackBoxEditor } from './packBox';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { requestFailed } from '../log/log';
import { setMapHandle } from './handle';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, LayerSpecification, Map as MlMap } from 'maplibre-gl';
import type { Feature, FeatureCollection } from 'geojson';
import { Protocol, type PMTiles } from 'pmtiles';
// MapLibre 6 finds its worker next to its own module, but only for http(s) pages. In the iOS app the page is
// capacitor://localhost, so we embed the worker source and start it from a blob: URL instead (works everywhere).
import workerSource from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';
import type { LoadedPart } from '../data/conditions';
import { packMapTiles, type OpenPack } from '../data/packStore';
import {
  basemap,
  directUrl,
  MAX_OVER,
  MAX_UNDER,
  mercatorBox,
  NAME_LAYERS,
  isTileset,
  isVector,
  stackLayers,
  tilePlace,
  tileUnder,
  type StackLayer,
  type TileLayer,
  TERRAIN_MAX_ZOOM,
  ROCK,
  type TileSource,
  sampleFieldCubic,
  scaleColor,
  type Activity,
  type BBox,
  type AvalancheForecast,
  type FieldLayerId,
  type GridGeometry,
  type LatLon,
  type LibraryRoute,
  type Observation,
  type RadarFrame,
  type Scale,
  type PhaseEstimator,
  type TerrainRule,
  type WeatherVariable,
} from '@whitelark/core';
import { OBSERVATION_KINDS } from '../ui/symbols';
import { ApiDown, mapTile, onlineTiles, type MapTiles } from './tileFetch';
import { clipTile, cutOut } from './tileMask';
import { nameAt, type MapPick } from './nameAt';
import { nameLayers, namesOver, vectorLayers, type Look } from './vector/look';
import { pictureLook, SHADE, type MapLook } from './vector/looks';
import { addPatterns } from './vector/patterns';
import { offersRock, ROCK_INK, rockLayers } from './vector/rock';
import { activeTerrains } from './terrainTiles';
import {
  dangerContext,
  fieldContext,
  filterContext,
  onlineDem,
  registerAnalysisProtocols,
  setDemProvider,
  sunContext,
} from './analysisProtocol';
import { onTerrain, rendererFor } from './fieldRenderers';
import { pictureSize, WeatherGl, type WeatherPicture } from './weatherGl';
import type { WindStyle } from './wind';
import { setWindIcons } from './windGlyph';
import { WindGl } from './windGl';
import { useHotkeys } from '../ui/hotkeys';
import { LibraryRoutes } from './libraryRoutes';
import { PhotoMarks, type PhotoMark } from './photoMarks';
import { RoutePoints } from './routePoints';
import { addWindModelLayers, setWindModel } from './windModelLayer';
import { WindAloftLayer } from './windAloftLayer';
import type { AloftView } from '../windAloft';
import type { WindModelResult } from '../windModel';
import { getScales, scalesVersion, solid } from '../scales';
import { detailScale } from '../prefs';
import { quietPosition, saveCamera, startCamera } from './startCamera';
import { attachUserMarker, watchState } from './userMarker';

export type LayerToggles = {
  slope: boolean;
  aspect: boolean;
  danger: boolean;
  /** The user's terrain filter (docs/PLAN-terrain-filter.md). */
  filter: boolean;
  arrows: boolean;
  observations: boolean;
  /** Weather stations: what was measured. */
  stations: boolean;
  regions: boolean;
  /** Ready-made routes, of the activities the view has on (docs/PLAN-routes.md). */
  routes: boolean;
  terrain3d: boolean;
};

/** Opacity per layer, 0–1. Base fades the base map, to let overlays stand out. */
export type LayerOpacity = {
  base: number;
  hillshade: number;
  weather: number;
  slope: number;
  aspect: number;
  danger: number;
  filter: number;
  /** Base map look: brightness 0.3–1 (dims the map under the overlays), saturation −1 (grey) to 0.5. */
  brightness: number;
  saturation: number;
};
export const DEFAULT_OPACITY: LayerOpacity = {
  base: 1,
  hillshade: 0.35,
  weather: 1,
  slope: 0.75,
  aspect: 0.7,
  danger: 0.7,
  filter: 0.7,
  brightness: 1,
  saturation: 0,
};

/** A route on the map. With a profile, the line is coloured by the terrain's slope under it. */
export type RouteLayer = {
  points: LatLon[];
  profile?: (LatLon & { slopeDeg: number })[];
  /** A position highlighted from the profile chart. */
  cursor?: LatLon;
  editable: boolean;
  /** Markers at its two ends only, while not edited (a ready-made route). */
  endsOnly?: boolean;
  /** The ready-made route it is, or was made from. */
  libraryId?: string;
};

export type Camera = {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  /** What the map shows (reported, not applied; not saved in views). */
  bounds?: BBox;
};

/** A value per grid cell, drawn as a smooth colour layer. `key` changes when the content does. */
export type FieldLayer = {
  key: string;
  layer: FieldLayerId;
  grid: GridGeometry;
  values: ArrayLike<number | null>;
  scale: Scale;
  /** For a layer of air (cloud): its top; values is its base. */
  upper?: ArrayLike<number | null>;
  /** A second field with its own scale (rain beside snow): per pixel, the larger in water shows. */
  second?: { values: ArrayLike<number | null>; scale: Scale; water: number; firstWater: number };
  /** Rain or snow on the terrain: values are all precipitation (mm/h); the estimator splits it per point, snow in `scale`. */
  phase?: {
    inputs: Partial<Record<WeatherVariable, ArrayLike<number | null>>>;
    estimator: PhaseEstimator;
    time: number;
    rain: Scale;
    snowCmPerMm: number;
  };
};
/** Sun and shade on the terrain at `time`; cloud cover (%) dims it. `key` changes when either does. */
export type SunLayer = {
  key: string;
  time: number;
  model: 'shadows' | 'light';
  cloud?: { grid: GridGeometry; values: ArrayLike<number | null> };
};
/** Arrows per grid cell. dir: where the wind comes from, degrees. */
export type ArrowLayer = {
  key: string;
  grid: GridGeometry;
  dir: ArrayLike<number | null>;
  spd: ArrayLike<number | null>;
};

/** What the map's own buttons work with (map/MapButtons): the map, MapLibre's location control and attribution text. */
export type MapControls = { map: MlMap; geo: maplibregl.GeolocateControl; attribution: HTMLElement };

type Props = {
  /** Avalanche regions and observations near the map. */
  core: LoadedPart;
  forecasts: AvalancheForecast[]; // for the selected day
  /** The terrain filter's rules (drawn when layers.filter is on). */
  terrainFilter: TerrainRule[];
  filterMix: boolean;
  /** Weather or history field: the map doesn't care which. */
  field?: FieldLayer;
  /** Weather layers the map draws itself: radar tiles, sun on the terrain. */
  radar?: RadarFrame;
  sun?: SunLayer;
  arrows?: ArrowLayer;
  windStyle: WindStyle;
  layers: LayerToggles;
  /** Base map provider id (see BASEMAPS in core). An offline pack replaces it with the pack's own map. */
  basemap: string;
  /** The look of the topo maps: the view's, or Night with the night theme. */
  mapLook: MapLook;
  /** Names from our own maps over imagery. */
  names: boolean;
  /** Rock drawn from LiDAR terrain, over the topo maps we draw ourselves. */
  rock: boolean;
  opacity: LayerOpacity;
  /** Move the camera here when `key` changes (applying a saved view). */
  camera?: Camera & { key: string };
  /** Filled in by the map: reads the current camera (saving a view). */
  cameraRef?: { current?: () => Camera };
  /** The 3D button in the map controls. */
  onToggle3d: () => void;
  /** Once the map is made: what its own buttons on the right rail work with (map/MapButtons, drawn by App). */
  onControls?: (c: MapControls) => void;
  /** The scale ruler is drawn into this element (the legend), not on the map. */
  scaleSlot?: HTMLElement | null;
  /** Camera after each move: zoom and latitude give the map scale in the legend. */
  onCameraChange?: (c: Camera) => void;
  route?: RouteLayer;
  /** The open route's points, changed on the map while it is edited. */
  onRoutePoints?: (points: LatLon[]) => void;
  /** Its photos, the one last looked at, and opening one. */
  routePhotos?: PhotoMark[];
  routePhoto?: string;
  onRoutePhoto?: (id: string) => void;
  /** A photo waits for its place: the next tap is it, whatever lies there. */
  placing?: boolean;
  /** When set, the map reads base map and terrain only from this offline pack. */
  pack?: OpenPack;
  pick?: { lat: number; lon: number };
  /** A tap on the map: where, and the name or sign there if any, at its own spot. */
  onPick: (p: LatLon, named?: MapPick) => void;
  /** A tap on the open route's line (within a finger's width), with the place tapped. */
  onRouteTap?: (p: { lat: number; lon: number }) => void;
  /** Ready-made routes: which activities and months, whether they can be asked for, the one whose card is open, and a tap on some. */
  routeKinds: Activity[];
  routeMonths: number[];
  /** Those users share too. */
  sharedRoutes: boolean;
  /** Only these, by id; all when undefined. */
  heartedRoutes?: string[];
  online: boolean;
  libraryId?: string;
  onLibraryRoutes?: (routes: LibraryRoute[], at: LatLon) => void;
  onObservation: (o: Observation) => void;
  /** Weather stations, drawn with the value the weather layer shows. */
  stations?: StationLayer;
  onStation?: (id: string) => void;
  /** The observation or station whose card is open: a ring around it (an observation's dot also on top of its neighbours'). */
  selected?: LatLon & { kind?: string };
  /** The sun layer has drawn every visible tile for this time (paces the sun animation). */
  onSunDrawn?: (time: number) => void;
  /** The local wind model: its box and, once solved, the result. */
  windModel?: { result?: WindModelResult; show: { speed: boolean; lines: boolean } };
  /** Wind aloft as 3D arrows (drawn only over 3D terrain). */
  aloft?: AloftView;
  /** A new offline pack's box, with handles to change it (map/packBox.ts). */
  packBox?: { box: BBox; onChange: (b: BBox) => void };
};

/**
 * A station on the map: a dot in the colour of its value (grey when it doesn't measure what the layer shows; hollow
 * when the value is old), the value beside it, and for wind an arrow where the wind blows.
 */
export type StationPoint = {
  id: string;
  lon: number;
  lat: number;
  color: string;
  label: string;
  dir?: number;
  old: boolean;
};
export type StationLayer = { key: string; points: StationPoint[] };

const aloftLayers = new WeakMap<MlMap, WindAloftLayer>();
/** A number for each profile: two of the same length can differ. */
const profileIds = new WeakMap<object, number>();
let profiles = 0;
const profileId = (p?: object) => {
  if (!p) return 0;
  if (!profileIds.has(p)) profileIds.set(p, ++profiles);
  return profileIds.get(p);
};
const libraries = new WeakMap<MlMap, LibraryRoutes>();

maplibregl.setWorkerUrl(URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' })));
registerAnalysisProtocols();
const pmtiles = new Protocol();
maplibregl.addProtocol('pmtiles', pmtiles.tile);

const DANGER_FILL = ['#999', '#4fb446', '#f8d225', '#f47a1f', '#dc1e1e', '#300'];

/**
 * The field as a picture over its box, bicubic between the grid's nodes, on the CPU: only to check the GPU's picture
 * against (weatherGl.ts draws it; dev console `whitelarkWeather.compare()`). Rows are spaced as the map draws them (Web
 * Mercator), so a box spanning all of Norway lines up with the coast at every latitude.
 */
export function fieldPixels({ grid: g, values, scale, second }: WeatherPicture): ImageData {
  const { w, h } = pictureSize(g);
  const img = new ImageData(w, h);
  const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const yN = merc(g.bbox.north),
    yS = merc(g.bbox.south);
  for (let py = 0; py < h; py++) {
    const y = yN - ((py + 0.5) / h) * (yN - yS);
    const lat = (360 / Math.PI) * Math.atan(Math.exp(y)) - 90;
    for (let px = 0; px < w; px++) {
      const lon = g.bbox.west + ((px + 0.5) / w) * (g.bbox.east - g.bbox.west);
      const a = sampleFieldCubic(g, values, lat, lon);
      const b = second ? sampleFieldCubic(g, second.values, lat, lon) : NaN;
      // Both in water equivalent: the one that brings more shows (NaN compares false: the first field wins).
      const useSecond = second && b * second.water > (Number.isNaN(a) ? 0 : a * second.firstWater);
      img.data.set(useSecond ? scaleColor(second.scale, b) : scaleColor(scale, a), 4 * (py * w + px));
    }
  }
  return img;
}

/**
 * The weather picture's canvas, which MapLibre shows as a canvas source, drawn by the graphics card (weatherGl.ts).
 * WebGL2 is required: MapLibre itself needs it, so there is no CPU path to keep in step. One per map.
 */
const weatherPainters = new WeakMap<MlMap, { canvas: HTMLCanvasElement; gl: WeatherGl; last?: FieldLayer }>();
function weatherPainter(m: MlMap) {
  let w = weatherPainters.get(m);
  if (!w) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    weatherPainters.set(m, (w = { canvas, gl: WeatherGl.create(canvas) }));
    if (import.meta.env.DEV)
      (window as unknown as { whitelarkWeather: unknown }).whitelarkWeather = { compare: () => compareWeather(m) };
  }
  return w;
}

/** For checking (dev console): the GPU's picture of the last field against the CPU's, channel by channel. */
function compareWeather(m: MlMap) {
  const w = weatherPainters.get(m);
  if (!w?.last) return { field: false };
  const t0 = performance.now();
  w.gl.draw(w.last);
  const gpu = w.gl.read(),
    t1 = performance.now();
  const cpu = fieldPixels(w.last).data,
    t2 = performance.now();
  let maxDiff = 0,
    off = 0,
    painted = 0;
  for (let k = 0; k < cpu.length; k++) {
    const d = Math.abs(cpu[k] - gpu[k]);
    if (d > maxDiff) maxDiff = d;
    if (d > 1) off++;
  }
  for (let k = 3; k < cpu.length; k += 4) if (cpu[k]) painted++;
  return {
    layer: w.last.layer,
    size: `${w.canvas.width}×${w.canvas.height}`,
    maxDiff,
    channelsOffByMoreThan1: off,
    painted,
    gpuMs: +(t1 - t0).toFixed(1),
    cpuMs: +(t2 - t1).toFixed(1),
  };
}
function paintWeather(m: MlMap, f: FieldLayer) {
  const w = weatherPainter(m);
  w.last = f;
  w.gl.draw(f);
  const src = m.getSource('weather') as maplibregl.CanvasSource;
  src.setCoordinates(corners(f.grid));
  // Not animated: one upload of the canvas now (play, then pause, which uploads it), and a repaint.
  src.play();
  src.pause();
  // In 3D the weather is drawn into each terrain tile's picture, which MapLibre keeps until told otherwise. For an
  // image source it redraws them all on a change, but for a canvas source only those under the one web map tile that
  // holds the picture's centre (MapLibre 6.21, map.ts `_handleTerrainDataEvent`); where the view sits at that tile's
  // corner, the rest kept the old hour while playing. So redraw them all, as for an image.
  m.terrain?.tileManager.releaseAllRTT();
}

function corners(g: GridGeometry): [[number, number], [number, number], [number, number], [number, number]] {
  const { west, east, north, south } = g.bbox;
  return [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
  ];
}

/** An observation's colour, by its kind. */
const obsColor = [
  'match',
  ['get', 'kind'],
  ...OBSERVATION_KINDS.flatMap((k) => [k.kind, k.color]),
  '#777',
] as unknown as maplibregl.ExpressionSpecification;

/** The base map shown: an open pack's own; none for an older pack, whose map is one picture layer. */
function shownMap({ pack, basemap: id }: Pick<Props, 'pack' | 'basemap'>) {
  const shown = pack ? pack.manifest.maps && pack.manifest.basemap : id;
  return shown ? basemap(shown) : undefined;
}

const vis = (on: boolean) => (on ? 'visible' : 'none');

/** What is drawn on the map without a colour of its own (wind, borders): dark on maps, white on imagery and on a dark map. */
const inkOf = (p: Props) => (p.mapLook === 'night' || shownMap(p)?.kind === 'satellite' ? '#fff' : '#000');

/** A number per wind model result, so a new answer redraws even when it looks the same. */
const resultIds = new WeakMap<object, number>();
let nextResultId = 1;
const resultId = (r?: object) => (r ? (resultIds.get(r) ?? (resultIds.set(r, nextResultId++), nextResultId - 1)) : 0);

export function MapView(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const loaded = useRef(false);
  const props = useRef(p);
  props.current = p;
  const marker = useRef<maplibregl.Marker | null>(null);
  const scaleEl = useRef<HTMLElement | null>(null);
  const windGl = useRef<WindGl | null>(null);

  // Create the map once.
  useEffect(() => {
    // Where the map was last time on this device, else a guess from the time zone (startCamera).
    const start = startCamera();
    const m = new maplibregl.Map({
      container: el.current!,
      center: start.camera.center,
      zoom: start.camera.zoom,
      pitch: start.camera.pitch,
      bearing: start.camera.bearing,
      maxPitch: 80,
      attributionControl: false, // added top-right: the footer covers the bottom
      style: {
        version: 8,
        sources: {
          // Two sources (MapLibre draws 3D terrain and relief shading best from separate ones), one download per tile:
          // whitelark-dem:// (below).
          dem: {
            type: 'raster-dem',
            tiles: ['whitelark-dem://{z}/{x}/{y}'],
            encoding: 'terrarium',
            tileSize: 256,
            maxzoom: TERRAIN_MAX_ZOOM,
            attribution: activeTerrains.map((t) => t.attribution).join(' · '),
          },
          hillshadeDem: {
            type: 'raster-dem',
            tiles: ['whitelark-dem://{z}/{x}/{y}'],
            encoding: 'terrarium',
            tileSize: 256,
            maxzoom: TERRAIN_MAX_ZOOM,
          },
        },
        layers: [
          { id: 'background', type: 'background', paint: { 'background-color': '#ffffff' } },
          { id: 'hillshade', type: 'hillshade', source: 'hillshadeDem', paint: { 'hillshade-exaggeration': 0.35 } },
        ],
      },
    });
    addPatterns(m);
    // MapLibre's own errors: a tile, a style, a layer. Our API's failures have their line already (tileFetch.ts).
    m.on('error', (e) => {
      if (e.error instanceof ApiDown) return;
      const source = (e as { sourceId?: string }).sourceId;
      requestFailed('map error', { part: 'map', source, err: e.error });
    });
    m.keyboard.disable(); // the app's hotkeys own the keyboard (arrows move time); + and − zoom, below
    // The buttons on the right rail are our own (MapButtons, drawn by App). MapLibre's location control is added for its
    // work (the dot, following), its button hidden (MapButtons.css); its attribution text is shown beside our "i". No zoom buttons: pinch,
    // scroll or + and − zoom.
    // Its dot is replaced by ours (userMarker: the theme's accent and a cone towards where the phone faces). GPS
    // accuracy, and time for a cold start out in the mountains.
    const geo = new maplibregl.GeolocateControl({
      trackUserLocation: true,
      showUserLocation: false,
      showAccuracyCircle: false,
      positionOptions: { enableHighAccuracy: true, maximumAge: 10e3, timeout: 20e3 },
    });
    m.addControl(geo, 'top-right');
    const detachMarker = attachUserMarker(m, geo);
    // Only a guess (first visit): the device's own position, if location is already allowed (no prompt).
    let touched = false; // the user moved the map first: leave it where they put it
    m.on('movestart', (e) => {
      if (e.originalEvent) touched = true;
    });
    if (start.guess)
      quietPosition().then((p) => {
        if (p && !touched && map.current === m && watchState(geo) === 'OFF')
          m.jumpTo({ center: [p.lon, p.lat], zoom: 10, pitch: 55 });
      });
    const attribution = new maplibregl.AttributionControl({ compact: false }).onAdd(m);
    attribution.remove();
    props.current.onControls?.({ map: m, geo, attribution });
    setMapHandle(m); // for the performance check (perf/)
    if (import.meta.env.DEV) (window as unknown as { whitelarkMap: MlMap }).whitelarkMap = m; // for debugging from the console
    // Not added as a control: its element is moved into the legend (scaleSlot).
    scaleEl.current = new maplibregl.ScaleControl({ maxWidth: 90 }).onAdd(m);
    scaleEl.current.remove();
    const camera = () => {
      const c = m.getCenter();
      const b = m.getBounds(),
        r = (x: number) => +x.toFixed(3);
      return {
        center: [+c.lng.toFixed(5), +c.lat.toFixed(5)] as [number, number],
        zoom: +m.getZoom().toFixed(2),
        pitch: Math.round(m.getPitch()),
        bearing: Math.round(m.getBearing()),
        bounds: { south: r(b.getSouth()), west: r(b.getWest()), north: r(b.getNorth()), east: r(b.getEast()) },
      };
    };
    m.on('moveend', () => {
      const c = camera();
      props.current.onCameraChange?.(c);
      saveCamera(c);
    });
    // At once: the weather in view must not wait for the base map's tiles. Again when it stands still (3D moves it a little).
    props.current.onCameraChange?.(camera());
    m.once('idle', () => props.current.onCameraChange?.(camera()));
    m.on('sourcedata', (e) => {
      if (
        e.sourceId === 'sun' &&
        m.getSource('sun') &&
        m.isSourceLoaded('sun') &&
        m.getLayoutProperty('sun', 'visibility') === 'visible'
      )
        props.current.onSunDrawn?.(sunContext.time);
    });

    m.on('load', () => {
      setWindIcons(m);
      m.addSource('regions', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      m.addLayer({
        id: 'regions-fill',
        type: 'fill',
        source: 'regions',
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0 },
      });
      m.addLayer({
        id: 'regions-line',
        type: 'line',
        source: 'regions',
        paint: { 'line-color': '#000', 'line-width': 1.2, 'line-dasharray': [4, 2] },
      });
      m.addLayer({
        id: 'regions-label',
        type: 'symbol',
        source: 'regions',
        layout: {
          'text-field': ['concat', ['get', 'name'], '  ', ['get', 'level']],
          'text-size': 13,
          'symbol-placement': 'point',
        },
        paint: { 'text-color': '#000', 'text-halo-color': '#fff', 'text-halo-width': 2 },
      });

      // The weather picture: a canvas the graphics card draws into (paintWeather), draped on the terrain like an image.
      m.addSource('weather', {
        type: 'canvas',
        canvas: weatherPainter(m).canvas,
        animate: false,
        coordinates: [
          [0, 1],
          [1, 1],
          [1, 0],
          [0, 0],
        ],
      });
      // Scale colours carry their own alpha, so the layer is drawn at full opacity.
      m.addLayer(
        {
          id: 'weather',
          type: 'raster',
          source: 'weather',
          paint: { 'raster-opacity': 1, 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
        },
        'regions-fill',
      );

      addWindModelLayers(m);
      // Ready-made routes: over the map and its terrain layers, under the wind, the points and the user's own route.
      const library = new LibraryRoutes(m, 'cfd-lines-casing');
      libraries.set(m, library);
      // The ground wind (arrows, barbs, particles) on the graphics card: windGl.ts.
      windGl.current = new WindGl(m, 'wind');
      const aloft = new WindAloftLayer();
      aloftLayers.set(m, aloft);
      m.addLayer(aloft);

      m.addSource('obs', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({
        id: 'obs',
        type: 'circle',
        source: 'obs',
        paint: {
          'circle-radius': 6,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#000',
          'circle-color': obsColor,
        },
      });
      m.on('click', 'obs', (e) => {
        if (props.current.placing || props.current.route?.editable) return;
        const id = e.features?.[0]?.properties?.id;
        const o = props.current.core.observations.find((x) => x.id === id);
        if (o) props.current.onObservation(o);
      });
      // Stations: under the observations (a report beats a station when both sit at the same spot).
      m.addSource('stations', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer(
        {
          id: 'stations-dir',
          type: 'symbol',
          source: 'stations',
          filter: ['has', 'dir'],
          layout: {
            'icon-image': 'arrow',
            'icon-rotate': ['get', 'dir'],
            'icon-rotation-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-size': 0.7,
            // The tail at the station, the head where the wind blows.
            'icon-offset': [0, -14],
          },
        },
        'obs',
      );
      m.addLayer(
        {
          id: 'stations',
          type: 'circle',
          source: 'stations',
          paint: {
            'circle-radius': 5.5,
            'circle-stroke-width': 2,
            'circle-stroke-color': '#000',
            'circle-color': ['case', ['get', 'old'], '#ffffff', ['get', 'color']],
          },
        },
        'obs',
      );
      m.addLayer(
        {
          id: 'stations-label',
          type: 'symbol',
          source: 'stations',
          minzoom: 7.5,
          filter: ['!=', ['get', 'label'], ''],
          layout: {
            'text-field': ['get', 'label'],
            'text-size': 12,
            'text-anchor': 'left',
            'text-offset': [0.8, 0],
            'text-optional': true,
          },
          paint: { 'text-color': '#000', 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
        },
        'obs',
      );
      // The picked observation or station: a white ring with a thin black edge, as the dots have, on a soft dark halo
      // that lifts it off the map. No colour of its own: colour is for data. The halo lies under the dots, the ring over.
      m.addSource('selected', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer(
        {
          id: 'selected-halo',
          type: 'circle',
          source: 'selected',
          paint: { 'circle-radius': 26, 'circle-color': '#000', 'circle-opacity': 0.55, 'circle-blur': 1 },
        },
        'stations-dir',
      );
      m.addLayer({
        id: 'selected',
        type: 'circle',
        source: 'selected',
        paint: { 'circle-radius': 7.5, 'circle-opacity': 0, 'circle-stroke-color': '#fff', 'circle-stroke-width': 4.5 },
      });
      m.addLayer({
        id: 'selected-edge',
        type: 'circle',
        source: 'selected',
        paint: { 'circle-radius': 12, 'circle-opacity': 0, 'circle-stroke-color': '#000', 'circle-stroke-width': 1.5 },
      });
      m.addLayer({
        id: 'selected-dot',
        type: 'circle',
        source: 'selected',
        filter: ['has', 'kind'],
        paint: {
          'circle-radius': 7,
          'circle-color': obsColor,
          'circle-stroke-color': '#000',
          'circle-stroke-width': 1.5,
        },
      });
      m.on('click', 'stations', (e) => {
        if (
          props.current.placing ||
          props.current.route?.editable ||
          m.queryRenderedFeatures(e.point, { layers: ['obs'] }).length
        )
          return;
        const id = e.features?.[0]?.properties?.id;
        if (id) props.current.onStation?.(String(id));
      });
      // A hand over what a click opens: observations, stations, ready-made routes, names and signs.
      m.on('mousemove', (e) => {
        if (e.originalEvent.buttons) return; // the map is being moved
        if (props.current.placing || props.current.route?.editable) {
          m.getCanvas().style.cursor = 'crosshair';
          return;
        }
        const over =
          m.queryRenderedFeatures(e.point, { layers: ['obs', 'stations'] }).length > 0 ||
          library.at(e.point, 3).length > 0 ||
          !!nameAt(m, tappable(), e.point, { lat: e.lngLat.lat, lon: e.lngLat.lng }, 0);
        m.getCanvas().style.cursor = over ? 'pointer' : '';
      });
      m.on('click', (e) => {
        const at = { lat: e.lngLat.lat, lon: e.lngLat.lng };
        // While a route is drawn, every tap is a point of it, whatever lies there; with a point picked, it lets go of it.
        if (props.current.placing) return props.current.onPick(at);
        if (props.current.route?.editable) {
          if (!routePoints.current?.unpick()) props.current.onPick(at);
          return;
        }
        if (m.queryRenderedFeatures(e.point, { layers: ['obs', 'stations'] }).length) return;
        // The route's line is thin: a box about a finger wide around the tap finds it.
        const r = 12,
          { x, y } = e.point;
        if (
          props.current.onRouteTap &&
          m.getLayer('route-casing') &&
          m.queryRenderedFeatures(
            [
              [x - r, y - r],
              [x + r, y + r],
            ],
            { layers: ['route-casing'] },
          ).length
        ) {
          // Another ready-made route right under the finger can still be picked, but not over the user's own line.
          const { route, onLibraryRoutes } = props.current;
          if (route?.endsOnly && onLibraryRoutes && library.at(e.point, 3).some((r) => r.id !== route.libraryId))
            return onLibraryRoutes(library.at(e.point), at);
          return props.current.onRouteTap(at);
        }
        // A name or sign right under the finger wins over a route: summits have both, and routes are long.
        const found = nameAt(m, tappable(), e.point, at, 0) ? [] : library.at(e.point);
        if (found.length && props.current.onLibraryRoutes) return props.current.onLibraryRoutes(found, at);
        props.current.onPick(at, nameAt(m, tappable(), e.point, at));
      });

      // Route: white casing, line coloured by slope class (black where gentler than the first class).
      m.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#fff', 'line-width': 7 },
      });
      m.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 3.5 },
      });
      m.addSource('route-cursor', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({
        id: 'route-cursor',
        type: 'circle',
        source: 'route-cursor',
        paint: {
          'circle-radius': 6,
          'circle-color': '#fff',
          'circle-stroke-color': '#000',
          'circle-stroke-width': 2.5,
        },
      });

      routePoints.current = new RoutePoints(m, (points) => props.current.onRoutePoints?.(points));
      const open = props.current.route;
      if (open) routePoints.current.set(open);
      photoMarks.current = new PhotoMarks(m, (id) => props.current.onRoutePhoto?.(id));
      photoMarks.current.set(props.current.routePhotos ?? NO_PHOTOS, props.current.routePhoto);

      loaded.current = true;
      sync(m, props.current, true);
    });
    map.current = m;
    if (props.current.cameraRef) props.current.cameraRef.current = camera;
    if (import.meta.env.DEV) (window as unknown as { __whitelarkMap: MlMap }).__whitelarkMap = m; // debugging
    return () => {
      detachMarker();
      libraries.get(m)?.remove();
      routePoints.current?.remove();
      routePoints.current = undefined;
      photoMarks.current?.remove();
      photoMarks.current = undefined;
      windGl.current?.remove();
      windGl.current = null;
      loaded.current = false; // a re-created map (e.g. hot reload) must not be synced before its own 'load'
      map.current = null;
      setMapHandle(undefined);
      m.remove();
    };
  }, []);

  // Push prop changes into the map.
  useEffect(() => {
    if (map.current && loaded.current) sync(map.current, p, false);
  });

  useHotkeys((e) => {
    const m = map.current;
    if (!m) return false;
    if (e.key === '+' || e.key === '=') m.zoomIn();
    else if (e.key === '-' || e.key === '−') m.zoomOut();
    else return false;
  });

  // The ground wind: the field when its hour changes, and what to show.
  const windKey = useRef('');
  useEffect(() => {
    const w = windGl.current;
    if (!w) return;
    // Only while it is on: turned off, the fine wind tiles are no longer loaded and the field falls back to the coarse
    // grid, which would show while the wind fades out. The last field stays for the fade.
    if (p.layers.arrows && p.arrows && p.arrows.key !== windKey.current) {
      windKey.current = p.arrows.key;
      w.setField(p.arrows.grid, p.arrows.dir, p.arrows.spd);
    }
    const ink = inkOf(p);
    // Under 3D wind aloft the ground wind steps back, so the two don't read as one.
    w.show(p.layers.arrows && !!p.arrows, p.windStyle, ink, p.layers.terrain3d && p.layers.arrows && p.aloft ? 0.3 : 1);
  });

  // A new offline pack's box: drawn with its handles while the offline panel makes one.
  const boxEditor = useRef<PackBoxEditor>(undefined);
  useEffect(() => {
    const m = map.current,
      b = p.packBox;
    if (!b) {
      boxEditor.current?.remove();
      boxEditor.current = undefined;
    } else if (m && boxEditor.current) boxEditor.current.set(b.box, b.onChange);
    else if (m) boxEditor.current = new PackBoxEditor(m, b.box, b.onChange);
  }, [p.packBox]);

  // The route's points, and changing them (made with the map, in its load handler).
  const routePoints = useRef<RoutePoints | undefined>(undefined);
  const { points: at = NO_POINTS, editable = false, endsOnly } = p.route ?? {};
  useEffect(() => routePoints.current?.set({ points: at, editable, endsOnly }), [at, editable, endsOnly]);

  const photoMarks = useRef<PhotoMarks | undefined>(undefined);
  const { routePhotos = NO_PHOTOS, routePhoto, placing = false } = p;
  useEffect(() => photoMarks.current?.set(routePhotos, routePhoto), [routePhotos, routePhoto]);
  useEffect(() => {
    map.current?.getContainer().classList.toggle('map-taps', editable || placing);
  }, [editable, placing]);

  useEffect(() => {
    if (p.scaleSlot && scaleEl.current) p.scaleSlot.replaceChildren(scaleEl.current);
  }, [p.scaleSlot]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!p.pick) return void marker.current?.remove();
    marker.current ??= new maplibregl.Marker({ color: 'var(--accent)' });
    marker.current.setLngLat([p.pick.lon, p.pick.lat]).addTo(m);
  }, [p.pick]);

  return <div ref={el} style={{ position: 'absolute', inset: 0 }} />;
}

const NO_POINTS: LatLon[] = [];
const NO_PHOTOS: PhotoMark[] = [];

// Diff-free sync: cheap enough for a POC. Keys guard the expensive parts.
const lastKeys = new WeakMap<MlMap, Record<string, string>>();
function sync(m: MlMap, p: Props, first: boolean) {
  const keys = lastKeys.get(m) ?? {};
  const changed = (k: string, v: string) => (keys[k] === v ? false : ((keys[k] = v), true));

  const renderer = p.field && rendererFor(p.field.layer);
  m.setLayoutProperty('weather', 'visibility', vis(renderer?.kind === 'colour'));
  m.setLayoutProperty('obs', 'visibility', vis(p.layers.observations));
  for (const id of ['stations', 'stations-dir', 'stations-label'])
    m.setLayoutProperty(id, 'visibility', vis(p.layers.stations && !!p.stations));
  for (const id of ['regions-fill', 'regions-line', 'regions-label'])
    m.setLayoutProperty(id, 'visibility', vis(p.layers.regions));

  const library = libraries.get(m);
  library?.show(
    p.layers.routes ? p.routeKinds : [],
    p.routeMonths,
    p.online && !p.pack,
    p.sharedRoutes,
    p.heartedRoutes,
  );
  library?.pick(p.libraryId);

  const packId = p.pack?.manifest.id ?? '';
  // Map detail (a device setting): the base map and analysis sources are made again at the new tile size.
  const detail = detailScale();
  const packChanged = changed('pack', `${packId}|${detail}`);
  if (packChanged) {
    applyBase(m, p.pack, detail);
    delete keys.terrain;
    first = true; // re-push forecasts into the new danger source
  }
  const provider = shownMap(p);
  const baseChanged = changed('basemap', provider?.id ?? '');
  if (baseChanged || packChanged) {
    applyBasemap(m, provider, detail, p.pack);
    steadyCentre(m);
  }
  const names = p.names && !p.pack && provider?.kind === 'satellite';
  if (changed('names', String(names))) applyNames(m, names);
  const rock = p.rock && !p.pack && !!provider && offersRock(provider);
  if (changed('rock', String(rock)) || (rock && baseChanged)) applyRock(m, rock, p.mapLook);
  m.setLayoutProperty('slope', 'visibility', vis(p.layers.slope));
  m.setLayoutProperty('aspect', 'visibility', vis(p.layers.aspect));
  m.setLayoutProperty('sun', 'visibility', vis(!!p.sun));
  // Wind aloft follows the wind direction setting: arrows, barbs or particles, like the wind on the ground.
  // The ground icons and the 3D symbols share the ink.
  const ink = inkOf(p);
  const aloft = aloftLayers.get(m),
    al = p.layers.terrain3d && p.layers.arrows ? p.aloft : undefined;
  if (aloft && changed('aloft', al ? `${al.key}/${p.windStyle}/${scalesVersion()}/${ink}` : '')) {
    if (!al)
      aloft.clear(p.layers.terrain3d); // arrows and barbs sink back into the ground arrows
    else if (p.windStyle === 'particles') aloft.setParticles(al.field, getScales().wind);
    else aloft.setSymbols(al.arrows, p.windStyle, getScales().wind, ink);
  }
  if (
    changed('windModel', [resultId(p.windModel?.result), JSON.stringify(p.windModel?.show), scalesVersion()].join('|'))
  )
    setWindModel(m, p.windModel?.result, getScales().wind, p.windModel?.show ?? { speed: false, lines: false });
  if (changed('radar', p.radar?.tiles ?? '')) applyRadar(m, p.radar);
  if (m.getLayer('radar')) m.setLayoutProperty('radar', 'visibility', vis(!!p.radar));
  if (p.sun && changed('sun', p.sun.key)) {
    Object.assign(sunContext, {
      time: p.sun.time,
      model: p.sun.model,
      cloud: p.sun.cloud,
      version: sunContext.version + 1,
    });
    (m.getSource('sun') as maplibregl.RasterTileSource).setTiles([
      `whitelark-sun://{z}/{x}/{y}?t=${sunContext.time}&m=${sunContext.model}&v=${sunContext.version}`,
    ]);
  }
  m.setLayoutProperty('danger', 'visibility', vis(p.layers.danger));
  m.setLayoutProperty('filter', 'visibility', vis(p.layers.filter && p.terrainFilter.some((r) => !r.off)));
  if (changed('filter', JSON.stringify([p.terrainFilter, p.filterMix])) || first) {
    filterContext.rules = p.terrainFilter;
    filterContext.mix = p.filterMix;
    filterContext.version++;
    (m.getSource('filter') as maplibregl.RasterTileSource).setTiles([
      `whitelark-filter://{z}/{x}/{y}?v=${filterContext.version}`,
    ]);
  }
  m.setLayoutProperty('field-terrain', 'visibility', vis(onTerrain(renderer)));
  m.setLayoutProperty('hillshade', 'visibility', vis(!p.pack && !!provider?.hillshade));
  const o = p.opacity;
  if (changed('opacity', JSON.stringify([o, p.mapLook])) || packChanged || baseChanged) {
    for (const id of [...BASE_PICTURES, 'topo-pack'])
      if (m.getLayer(id)) m.setPaintProperty(id, 'raster-opacity', o.base);
    lookVectors(m, { opacity: o.base, brightness: o.brightness, saturation: o.saturation, map: p.mapLook });
    for (const r of ROCK) {
      const id = `rock-${r.id}:hachure`;
      if (m.getLayer(id)) m.setPaintProperty(id, 'fill-color', ROCK_INK[p.mapLook]);
    }
    const shade = SHADE[p.mapLook];
    m.setPaintProperty('background', 'background-color', shade.background);
    for (const id of ['hillshade', 'hillshade-pack'])
      if (m.getLayer(id)) {
        m.setPaintProperty(id, 'hillshade-exaggeration', o.hillshade);
        m.setPaintProperty(id, 'hillshade-shadow-color', shade.shadow);
        m.setPaintProperty(id, 'hillshade-highlight-color', shade.highlight);
        m.setPaintProperty(id, 'hillshade-accent-color', shade.accent);
      }
    m.setPaintProperty('weather', 'raster-opacity', o.weather);
    m.setPaintProperty('field-terrain', 'raster-opacity', o.weather);
    m.setPaintProperty('slope', 'raster-opacity', o.slope);
    m.setPaintProperty('aspect', 'raster-opacity', o.aspect);
    m.setPaintProperty('sun', 'raster-opacity', o.weather);
    if (m.getLayer('radar')) m.setPaintProperty('radar', 'raster-opacity', o.weather);
    m.setPaintProperty('danger', 'raster-opacity', o.danger);
    m.setPaintProperty('filter', 'raster-opacity', o.filter);
    const picture = pictureLook(
      p.mapLook,
      provider ? provider.kind === 'satellite' : (p.pack?.manifest.imagery ?? p.pack?.manifest.hillshade === false),
      o.brightness,
    );
    m.setPaintProperty('regions-line', 'line-color', inkOf(p));
    for (const id of [...BASE_PICTURES, 'topo-pack'])
      if (m.getLayer(id)) {
        m.setPaintProperty(id, 'raster-brightness-min', picture.min);
        m.setPaintProperty(id, 'raster-brightness-max', picture.max);
        // A map underneath: its own calming, and the user's saturation on top of it.
        const own = id.startsWith('base-under-') ? (provider?.under?.[parseInt(id.slice(11), 10)]?.saturation ?? 0) : 0;
        m.setPaintProperty(id, 'raster-saturation', Math.max(-1, Math.min(1, own + picture.grey + o.saturation)));
      }
  }
  // Edited colour scales: redraw the terrain overlays (they read the scales when a tile is made).
  if (changed('scales', String(scalesVersion())) && !first) {
    (m.getSource('slope') as maplibregl.RasterTileSource).setTiles([
      `whitelark-slope://{z}/{x}/{y}?s=${scalesVersion()}`,
    ]);
    (m.getSource('aspect') as maplibregl.RasterTileSource).setTiles([
      `whitelark-aspect://{z}/{x}/{y}?s=${scalesVersion()}`,
    ]);
    sunContext.version++;
    (m.getSource('sun') as maplibregl.RasterTileSource).setTiles([
      `whitelark-sun://{z}/{x}/{y}?t=${sunContext.time}&m=${sunContext.model}&v=${sunContext.version}`,
    ]);
    dangerContext.version++;
    (m.getSource('danger') as maplibregl.RasterTileSource).setTiles([
      `whitelark-danger://{z}/{x}/{y}?v=${dangerContext.version}`,
    ]);
    delete keys.route;
  }
  if (p.camera && changed('camera', p.camera.key) && !first) {
    const { center, zoom, pitch, bearing } = p.camera;
    m.flyTo({ center, zoom, pitch, bearing, duration: 1200 });
  }

  const was3d = keys.terrain?.startsWith('true');
  if (changed('terrain', `${p.layers.terrain3d}/${packId}`)) {
    m.setTerrain(p.layers.terrain3d ? { source: p.pack ? 'dem-pack' : 'dem', exaggeration: 1.2 } : null);
    // The 3D button also tilts: flat map when off, a tilted view when turned on from flat.
    if (!first && was3d !== undefined && was3d !== p.layers.terrain3d) {
      if (!p.layers.terrain3d) m.easeTo({ pitch: 0, duration: 600 });
      else if (m.getPitch() < 20) m.easeTo({ pitch: 55, duration: 600 });
    }
  }
  // After the terrain switch: changing terrain cancels a running camera animation.
  if (packChanged && p.pack) {
    const bb = p.pack.manifest.bbox;
    m.fitBounds([bb.west, bb.south, bb.east, bb.north], { padding: 40, pitch: 55, duration: 1500 });
  }

  // The regions too: they come in after the map is made, and there may be no forecast.
  const fcKey = [...p.core.regions.map((r) => r.id), ...p.forecasts.map((f) => `${f.regionId}:${f.validFrom}`)].join();
  if (changed('forecasts', fcKey) || first) {
    dangerContext.regions = p.core.regions;
    dangerContext.forecasts = p.forecasts;
    dangerContext.version++;
    (m.getSource('danger') as maplibregl.RasterTileSource).setTiles([
      `whitelark-danger://{z}/{x}/{y}?v=${dangerContext.version}`,
    ]);
    (m.getSource('regions') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: p.core.regions.map((r) => {
        const f = p.forecasts.find((x) => x.regionId === r.id);
        return {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [r.polygon] },
          properties: { name: r.name, level: f ? String(f.dangerLevel) : '?', color: DANGER_FILL[f?.dangerLevel ?? 0] },
        };
      }),
    });
  }

  // By the observations themselves: the core files near the map come and go as it moves (a new part, the same time).
  const obsKey = `${p.core.generatedAt}/${p.core.observations.length}/${p.core.observations[0]?.id ?? ''}`;
  if (changed('obs', obsKey) || first)
    (m.getSource('obs') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: p.core.observations.map((o) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [o.position.lon, o.position.lat] },
        properties: { id: o.id, kind: o.kinds[0] },
      })),
    });

  const sel = p.selected;
  if (changed('selected', JSON.stringify(sel ?? null)) || first)
    (m.getSource('selected') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: sel
        ? [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [sel.lon, sel.lat] },
              properties: sel.kind ? { kind: sel.kind } : {},
            },
          ]
        : [],
    });

  if (p.field && renderer && changed('field', p.field.key)) {
    if (renderer.kind === 'colour') paintWeather(m, p.field);
    else {
      const ph = p.field.phase,
        style = renderer.kind === 'terrain-threshold' ? renderer : undefined;
      const phase = ph && renderer.kind === 'terrain-phase' ? { ...ph, snow: p.field.scale } : undefined;
      Object.assign(fieldContext, {
        grid: p.field.grid,
        values: p.field.values,
        upper: p.field.upper,
        style,
        phase,
        version: fieldContext.version + 1,
      });
      (m.getSource('field-terrain') as maplibregl.RasterTileSource).setTiles([
        `whitelark-field://{z}/{x}/{y}?v=${fieldContext.version}`,
      ]);
    }
  }
  const r = p.route;
  if (changed('route', JSON.stringify([r?.points, profileId(r?.profile)])) || first)
    (m.getSource('route') as GeoJSONSource).setData(routeLines(r));
  if (changed('routeCursor', JSON.stringify(r?.cursor ?? null)) || first)
    (m.getSource('route-cursor') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: r?.cursor
        ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: [r.cursor.lon, r.cursor.lat] }, properties: {} }]
        : [],
    });

  if (p.stations && changed('stations', p.stations.key)) {
    // A new hour of the same values: no fade (see noFade). A new layer keeps the fade.
    const field = p.stations.key.split('|')[0];
    if (changed('stationsField', field) === false) noFade(m);
    (m.getSource('stations') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: p.stations.points.map(({ lon, lat, dir, ...props }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: dir === undefined ? props : { ...props, dir },
      })),
    });
  }

  lastKeys.set(m, keys);
}

/**
 * Labels without their fade for a moment. With the fade, MapLibre places the labels of new data at most every 300 ms
 * and then fades them in, so while playing or dragging the time, the stations' values (new data each hour) kept
 * blinking out. Without it they are placed in the frame the data comes in. The fade comes back when the time rests,
 * for layers turned on and the map moved. MapLibre 6.21 has no setter: `_fadeDuration` is its own field.
 */
const fadeBack = new WeakMap<MlMap, { fade: number; timer: ReturnType<typeof setTimeout> }>();
function noFade(m: MlMap) {
  const mm = m as unknown as { _fadeDuration: number };
  const was = fadeBack.get(m);
  if (was) clearTimeout(was.timer);
  const fade = was?.fade ?? mm._fadeDuration;
  mm._fadeDuration = 0;
  fadeBack.set(m, {
    fade,
    timer: setTimeout(() => {
      mm._fadeDuration = fade;
      fadeBack.delete(m);
    }, 1000),
  });
}

/** Route as line pieces: per profile sample, coloured by slope class; or straight legs before the profile is in. */
function routeLines(r?: RouteLayer): FeatureCollection {
  if (!r || r.points.length < 2) return { type: 'FeatureCollection', features: [] };
  const line = (a: LatLon, b: LatLon, color: string): Feature => ({
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [
        [a.lon, a.lat],
        [b.lon, b.lat],
      ],
    },
    properties: { color },
  });
  if (!r.profile)
    return { type: 'FeatureCollection', features: r.points.slice(1).map((b, i) => line(r.points[i], b, '#000')) };
  const stops = getScales().slope.stops;
  const colorOf = (deg: number) => {
    let c = '#000000';
    for (const [v, col] of stops) if (deg >= v) c = solid(col);
    return c;
  };
  // Merge runs of the same colour: fewer features, smoother joins.
  const features: Feature[] = [];
  let run: number[][] = [],
    color = '';
  r.profile.forEach((s, i) => {
    const c = i === 0 ? colorOf(s.slopeDeg) : colorOf(Math.max(s.slopeDeg, r.profile![i - 1].slopeDeg));
    if (c !== color && run.length) {
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [...run, [s.lon, s.lat]] },
        properties: { color },
      });
      run = [run[run.length - 1]];
    }
    color = c;
    run.push([s.lon, s.lat]);
  });
  if (run.length > 1)
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: run }, properties: { color } });
  return { type: 'FeatureCollection', features };
}

/** Radar: its own tile source per frame, under the map features. Tiles stop at the provider's max zoom and stretch. */
function applyRadar(m: MlMap, f?: RadarFrame) {
  if (m.getLayer('radar')) m.removeLayer('radar');
  if (m.getSource('radar')) m.removeSource('radar');
  if (!f) return;
  m.addSource('radar', {
    type: 'raster',
    tiles: [f.tiles],
    tileSize: 256,
    maxzoom: f.maxZoom,
    attribution: f.attribution,
  });
  m.addLayer({ id: 'radar', type: 'raster', source: 'radar', paint: { 'raster-fade-duration': 0 } }, 'field-terrain');
}

/**
 * Tilted, MapLibre gives every tile its own detail level from its distance to the camera, rounded: the line where the
 * level changes then often runs through the middle of the screen, half the view finer than the other half. Here the
 * tiles between half and twice the centre's distance (the middle of the screen) all get the level MapLibre gives the
 * centre; only the nearer foreground may be finer and the far ground towards the horizon coarser (MapLibre's own
 * rule there). Not for the 3D terrain's mesh (`dem`).
 */
const STEADY_NEAR = 0.5,
  STEADY_FAR = 2;
/** With whole levels rounded, a source's first zoom shows from half a zoom before it. */
const DRAWN_EARLY = 0.5;
type TileZoomFn = (centreZoom: number, d2: number, dz: number, dCentre: number, fov: number) => number;
function steadyCentre(m: MlMap) {
  const ids = [
    ...BASE_LAYERS.flatMap((id) => [id, farOut(id)]),
    'topo-pack',
    'dem-pack',
    'hillshadeDem',
    'slope',
    'danger',
    'filter',
    'field-terrain',
    'aspect',
    'sun',
  ];
  for (const id of ids) {
    if (!m.getSource(id)) continue;
    m.setSourceTileLodParams(9.314, 3, id); // MapLibre's default rule, to fall back on away from the middle
    const src = m.getSource(id) as unknown as { type: string; minzoom: number; calculateTileZoom: TileZoomFn };
    const own = src.calculateTileZoom;
    src.calculateTileZoom = (zc, d2, dz, dCentre, fov) => {
      const z = own(zc, d2, dz, dCentre, fov),
        r = Math.hypot(d2, dz) / dCentre;
      // MapLibre's own level at the screen's centre (a little coarser than flat when tilted, to save tiles), as a
      // whole level whether MapLibre then floors or rounds it.
      const centre = Math.round(own(zc, Math.sqrt(Math.max(0, dCentre * dCentre - dz * dz)), dz, dCentre, fov)) + 0.25;
      const level = r < STEADY_NEAR ? Math.max(z, centre) : r > STEADY_FAR ? Math.min(z, centre) : centre;
      // Our own drawings show from where a flat map first asks for them, and to the horizon: no map is under them.
      const first = src.type === 'vector' ? src.minzoom : Infinity; // read here: it is set a moment after the source
      return zc >= first - DRAWN_EARLY ? Math.max(level, first + 0.25) : level;
    };
  }
}

/**
 * A map underneath only shows where the maps above it are empty, so its tiles that a map above fills wholly are
 * skipped: `whitelark-tile://<layer>/{z}/{x}/{y}` answers those with an empty tile at once, without a download, and
 * fetches the rest. On a first load in Norway this halves the base map's downloads. Which layer draws which tile is
 * core's (mapStack.ts), the same rule offline packs keep to. Where one of our own tile sets covers a country, the maps
 * under it are skipped the same way and cut out of the tiles across its border, so they don't show while ours loads
 * (`tileUnder`), unless the set is known to be missing. `from`: the network, or the offline pack open.
 */
type Placed = { layer: TileLayer; from: MapTiles };
const rasters = new Map<string, Placed>();
/** The base map's vector maps (vector/), by source: each is many layers, where a raster map is one. */
const vectors = new Map<string, { tileset: string; saturation: number; parts: string[] }>();
/** The layers of names and signs on the map now, by source: what a tap can find (nameAt.ts). */
const named = new Map<string, string[]>();
const tappable = () => [...named.values()].flat();
const namesIn = (parts: LayerSpecification[]) =>
  parts.filter((p) => p.type === 'symbol' || p.type === 'circle').map((p) => p.id);
/** The map settings' opacity, brightness and saturation on the vector maps, each with its own calming in the stack. */
function lookVectors(m: MlMap, { saturation, ...look }: Look) {
  for (const [id, v] of vectors) {
    const own = Math.max(-1, Math.min(1, v.saturation + saturation));
    for (const l of vectorLayers(v.tileset, id, { ...look, saturation: own }))
      for (const [name, value] of Object.entries(l.paint ?? {}))
        m.setPaintProperty(l.id, name as Parameters<MlMap['setPaintProperty']>[1], value);
  }
}
/**
 * How many tiles load at once (MapLibre's default is 16, its queue for every raster source together). A first view
 * asks for some 500 tiles (base map, terrain, hillshade, the analysis layers) that each come quickly; at 16 they
 * waited in line for 20 s. The browser still keeps to its own limit per server.
 */
maplibregl.setMaxParallelImageRequests(64);
/** The online elevation tiles for the 3D terrain and the relief shading, from the one download per tile that the terrain
 *  layers share (onlineDem in terrainTiles.ts). */
maplibregl.addProtocol('whitelark-dem', async (params, abort) => {
  const [z, x, y] = params.url.slice('whitelark-dem://'.length).split('/').map(Number);
  const data = await onlineDem.tile(z, x, y, abort.signal);
  if (!data) throw new Error(`No elevation tile ${z}/${x}/${y}`);
  return { data };
});
/**
 * Tiles our API failed to give, by source: asked for again after its pause. With nothing under them, they would stay
 * empty until the map is moved away and back.
 */
const failed = new Map<string, { z: number; x: number; y: number }[]>();
let onBaseMap: MlMap | undefined;
let retry: number | undefined;
function askAgain(source: string, tile: { z: number; x: number; y: number }, at: number) {
  failed.set(source, [...(failed.get(source) ?? []), tile]);
  retry ??= window.setTimeout(
    () => {
      retry = undefined;
      const all = [...failed];
      failed.clear();
      for (const [id, tiles] of all) if (onBaseMap?.getSource(id)) onBaseMap.refreshTiles(id, tiles);
    },
    Math.max(0, at - performance.now()) + 50,
  );
}

/**
 * Base map tiles that come from our prebuilt sets (tileFetch.ts), are skipped under a map that fills them, or are kept
 * to their country in Auto (tileMask.ts: none outside it, clipped across its border).
 */
maplibregl.addProtocol('whitelark-tile', async (params, abort) => {
  const [source, ...zxy] = params.url.slice('whitelark-tile://'.length).split('/');
  const [z, x, y] = zxy.map(Number);
  try {
    return await baseTile(source, z, x, y, abort.signal);
  } catch (e) {
    if (e instanceof ApiDown) askAgain(source, { z, x, y }, e.retryAt);
    throw e;
  }
});
maplibregl.addProtocol('whitelark-rock', async (params, abort) => {
  const [source, ...zxy] = params.url.slice('whitelark-rock://'.length).split('/');
  const [z, x, y] = zxy.map(Number),
    r = ROCK.find((q) => `rock-${q.id}` === source)!;
  try {
    return { data: (await mapTile(r.tiles, z, x, y, abort.signal)) ?? new ArrayBuffer(0) };
  } catch (e) {
    if (e instanceof ApiDown) askAgain(source, { z, x, y }, e.retryAt);
    throw e;
  }
});
async function baseTile(id: string, z: number, x: number, y: number, signal: AbortSignal) {
  const r = rasters.get(id);
  if (!r) throw new Error(`No base map layer called ${id}`);
  const { layer: l, from } = r,
    place = tilePlace(l, z, x, y, false);
  // A vector tile isn't cut at the border: its ground ends where its data does. None there: an empty one.
  if (isVector(l.tiles))
    return {
      data: (place !== 'skip' && (await from.tile(l, z, x, y, signal))) || new ArrayBuffer(0),
    };
  const box = mercatorBox(z, x, y),
    drawn = place === 'skip' ? [] : (l.drawnBy?.(box, z) ?? []),
    gone = await Promise.all(drawn.map((d) => from.missing(d))),
    { skip, cut } = tileUnder(l, box, z, (s) => drawn.some((d, i) => d.tiles === s && gone[i]));
  const blank = async () => ({ data: await createImageBitmap(new ImageData(1, 1)) }); // a new one each time: MapLibre uses it up
  if (place === 'skip' || skip) return blank();
  const data = await from.tile(l, z, x, y, signal);
  if (!data && from !== onlineTiles) return blank(); // the pack has none there: the maps under it show
  if (!data) throw new Error(`No tile for ${id} at ${z}/${x}/${y}`);
  const own = place === 'clip' ? await clipTile(data, l.area!, box) : data;
  if (!cut.length) return { data: own };
  return { data: cutOut(own instanceof ImageBitmap ? own : await createImageBitmap(new Blob([own])), cut, box) };
}

/** The base map's layers: the maps underneath (`under`, bottom first), the provider's own, then its overlays: as many
 * as the base maps with the most need (core's MAX_UNDER, MAX_OVER). */
const BASE_LAYERS = [
  ...Array.from({ length: MAX_UNDER }, (_, i) => `base-under-${i}`),
  'base',
  ...Array.from({ length: MAX_OVER }, (_, i) => `base-over-${i}`),
];
/** The part of a base map's layer that lies over our hillshade (core's `ownReliefFrom`), from the same source. */
const overRelief = (id: string) => `${id}:relief`;
/** The world map further out than our own drawings start (core's `drawnFrom`), whole: a source of its own, as from there
 *  in (half a zoom before, DRAWN_EARLY) its tiles have our countries cut out. */
const farOut = (id: string) => `${id}:far`;
/** Every raster layer the base map may have. */
const BASE_PICTURES = BASE_LAYERS.flatMap((id) => [id, overRelief(id), farOut(id)]);

const isOver = (l: StackLayer) => typeof l.role === 'object' && 'over' in l.role;

/** Keeps names that lie over the hillshade off the picture maps above theirs, which have names of their own: a filter
 *  for each country's outline with its margin. */
const clearOf = (above: StackLayer[]) =>
  above.flatMap(({ area, tiles }) =>
    area && !(isTileset(tiles) && tiles.vector)
      ? [
          [
            '>',
            ['distance', { type: 'MultiPolygon', coordinates: area.shape.rings.map((ring) => [ring]) }],
            area.growKm * 1000,
          ],
        ]
      : [],
  );

/**
 * The base map: raster sources + layers, swapped when the provider changes. The maps underneath show where the ones
 * above are empty (Kartverket outside Norway, swisstopo outside its box). From an offline pack (`pack`), the same layers
 * for the maps it holds, their tiles only from it. None for an older pack (applyBase's `topo-pack`).
 * `detail` 2: each tile drawn at half its size, so the map asks for the next zoom's tiles and a map pixel is a screen
 * pixel on a sharp screen (the base map's text at half size).
 */
function applyBasemap(m: MlMap, provider?: ReturnType<typeof basemap>, detail: 1 | 2 = 1, pack?: OpenPack) {
  for (const id of BASE_LAYERS) {
    for (const part of vectors.get(id)?.parts ?? []) if (m.getLayer(part)) m.removeLayer(part);
    for (const layer of [id, overRelief(id), farOut(id)]) if (m.getLayer(layer)) m.removeLayer(layer);
    for (const source of [id, farOut(id)]) {
      if (m.getSource(source)) m.removeSource(source);
      failed.delete(source);
      rasters.delete(source);
    }
    named.delete(id);
  }
  onBaseMap = m;
  vectors.clear();
  if (!provider) return;
  const before = pack ? 'hillshade-pack' : 'hillshade',
    from = pack ? packMapTiles(pack) : onlineTiles,
    held = new Map(pack?.manifest.maps?.map((q) => [q.map, q]));
  const stack = stackLayers(provider).filter((l) => !pack || (held.has(l.map.id) && !isOver(l)));
  for (const l of stack) {
    const id =
      l.role === 'own' ? 'base' : 'under' in l.role ? `base-under-${l.role.under}` : `base-over-${l.role.over}`;
    // Tiles only where the map has data (Kartverket: Norway and Svalbard, not asked for over Switzerland).
    const { tileSize } = l.tiles,
      [minzoom, maxzoom] = held.get(l.map.id)?.zooms ?? [l.tiles.minzoom, l.tiles.maxzoom],
      b = pack?.manifest.bbox ?? l.bounds;
    // Through our own protocol (tileFetch.ts) unless MapLibre can fetch the provider's address itself.
    const url = directUrl(l.tiles),
      own = !!pack || !url || !!l.filled || !!l.area || !!l.drawnBy;
    if (own) rasters.set(id, { layer: l, from });
    if (isVector(l.tiles)) {
      m.addSource(id, {
        type: 'vector',
        tiles: [`whitelark-tile://${id}/{z}/{x}/{y}`],
        minzoom,
        maxzoom,
        attribution: l.map.attribution,
        ...(b && { bounds: [b.west, b.south, b.east, b.north] }),
      });
      const parts = vectorLayers(l.tiles.tileset, id, { opacity: 1, brightness: 1, saturation: l.saturation });
      const order = m.getLayersOrder(),
        overShade = namesOver(l.tiles.tileset) && order[order.indexOf('hillshade') + 1],
        clear = overShade ? clearOf(stack.slice(stack.indexOf(l) + 1)) : [];
      for (const part of parts) {
        // Names along lines stay under it: there are many, and the filter is slow on lines.
        const point =
          part.type === 'circle' || (part.type === 'symbol' && part.layout?.['symbol-placement'] !== 'line');
        const placed = { ...part, ...(l.drawnTo && { maxzoom: l.drawnTo }) } as LayerSpecification;
        if (overShade && point) {
          const own = 'filter' in placed && placed.filter ? [placed.filter] : [];
          m.addLayer({ ...placed, filter: ['all', ...own, ...clear] } as LayerSpecification, overShade);
        } else m.addLayer(placed, before);
      }
      vectors.set(id, { tileset: l.tiles.tileset, saturation: l.saturation, parts: parts.map((p) => p.id) });
      named.set(id, namesIn(parts));
      continue;
    }
    const addSource = (id: string) =>
      m.addSource(id, {
        type: 'raster',
        tiles: [own ? `whitelark-tile://${id}/{z}/{x}/{y}` : url!],
        tileSize: tileSize / detail,
        minzoom,
        maxzoom,
        attribution: l.map.attribution,
        ...(b && { bounds: [b.west, b.south, b.east, b.north] }),
      });
    addSource(id);
    const drawnFrom = l.drawnFrom && l.drawnFrom - DRAWN_EARLY;
    if (drawnFrom) {
      rasters.set(farOut(id), { layer: { ...l, drawnBy: undefined }, from });
      addSource(farOut(id));
      m.addLayer({ id: farOut(id), type: 'raster', source: farOut(id), maxzoom: drawnFrom }, before);
    }
    // A map with its own relief that takes over from our drawing: from there it lies over our hillshade.
    const reliefFrom = l.ownReliefFrom;
    m.addLayer(
      {
        id,
        type: 'raster',
        source: id,
        ...(drawnFrom && { minzoom: drawnFrom }),
        ...(reliefFrom && { maxzoom: reliefFrom }),
      },
      before,
    );
    if (reliefFrom) {
      const order = m.getLayersOrder();
      m.addLayer(
        { id: overRelief(id), type: 'raster', source: id, minzoom: reliefFrom },
        order[order.indexOf('hillshade') + 1],
      );
    }
  }
}

/** The names, heights and signs of our own maps over imagery: from the same tiles as the maps, so nothing more is
 *  hosted. Only the countries in view are fetched. They don't follow the base map's opacity and colour: they stay
 *  readable over dimmed imagery. */
function applyNames(m: MlMap, on: boolean) {
  NAME_LAYERS.forEach((l, i) => {
    const id = `names-${i}`,
      { tiles, bounds: b } = l;
    if (!isTileset(tiles)) return;
    const parts = nameLayers(tiles.tileset, id);
    for (const part of parts) if (m.getLayer(part.id)) m.removeLayer(part.id);
    if (m.getSource(id)) m.removeSource(id);
    failed.delete(id);
    rasters.delete(id);
    named.delete(id);
    if (!on) return;
    rasters.set(id, { layer: l, from: onlineTiles });
    named.set(id, namesIn(parts));
    m.addSource(id, {
      type: 'vector',
      tiles: [`whitelark-tile://${id}/{z}/{x}/{y}`],
      minzoom: tiles.minzoom,
      maxzoom: tiles.maxzoom,
      attribution: l.map.attribution,
      ...(b && { bounds: [b.west, b.south, b.east, b.north] }),
    });
    // Where the drawings' own names lie: over the base map, under the weather and the terrain layers.
    const order = m.getLayersOrder(),
      before = order[order.indexOf('hillshade') + 1];
    for (const part of parts) m.addLayer(part, before);
  });
}

/**
 * The rock drawn from LiDAR: over its country's ground, under that map's 100 m contour lines (never part of the rock),
 * trails and names; so put back when the base map changes. Austria's map holds BEV's own rock at the Reißkofel: that gives
 * way, or the two drawings lie on top of each other.
 */
function applyRock(m: MlMap, on: boolean, look: MapLook) {
  for (const l of m.getStyle().layers)
    if ('source-layer' in l && l['source-layer'] === 'hachure' && rasters.get(l.source)?.layer.map.id === 'bev-topo')
      m.setLayoutProperty(l.id, 'visibility', vis(!on));
  for (const r of ROCK) {
    const id = `rock-${r.id}`,
      parts = rockLayers(id, look);
    for (const part of parts) if (m.getLayer(part.id)) m.removeLayer(part.id);
    if (m.getSource(id)) m.removeSource(id);
    failed.delete(id);
    if (!on) continue;
    const { minzoom, maxzoom } = r.tiles,
      b = r.bounds;
    m.addSource(id, {
      type: 'vector',
      tiles: [`whitelark-rock://${id}/{z}/{x}/{y}`],
      minzoom,
      maxzoom,
      attribution: r.attribution,
      bounds: [b.west, b.south, b.east, b.north],
    });
    const contours = m
      .getStyle()
      .layers.filter(
        (l) =>
          l.id.endsWith(':contour-index') && 'source' in l && rasters.get(l.source as string)?.layer.map.id === r.map,
      )
      .at(-1);
    for (const part of parts) m.addLayer(part, contours?.id ?? 'hillshade');
  }
}

/**
 * Terrain and analysis sources: online, or from an offline pack; with an older pack, its map too (one picture layer).
 * In pack mode nothing here touches the network.
 */
function applyBase(m: MlMap, pack?: OpenPack, detail: 1 | 2 = 1) {
  const size = 256 / detail;
  for (const id of ['field-terrain', 'sun', 'filter', 'danger', 'aspect', 'slope', 'hillshade-pack', 'topo-pack'])
    if (m.getLayer(id)) m.removeLayer(id);
  m.setTerrain(null);
  for (const id of ['field-terrain', 'sun', 'filter', 'danger', 'aspect', 'slope', 'dem-pack', 'topo-pack'])
    if (m.getSource(id)) m.removeSource(id);

  let analysis: { maxzoom: number; bounds?: [number, number, number, number] } = { maxzoom: onlineDem.maxZoom };
  if (pack) {
    const { bbox, zooms } = pack.manifest;
    const bounds: [number, number, number, number] = [bbox.west, bbox.south, bbox.east, bbox.north];
    const url = (a: PMTiles) => {
      pmtiles.add(a);
      return `pmtiles://${a.source.getKey()}/{z}/{x}/{y}`;
    };
    if (pack.archives.topo && zooms.topo) {
      m.addSource('topo-pack', {
        type: 'raster',
        tiles: [url(pack.archives.topo)],
        tileSize: size,
        bounds,
        minzoom: zooms.topo[0],
        maxzoom: zooms.topo[1],
        attribution: pack.manifest.attribution?.topo ?? '© Kartverket',
      });
      m.addLayer({ id: 'topo-pack', type: 'raster', source: 'topo-pack' }, 'hillshade');
    }
    m.addSource('dem-pack', {
      type: 'raster-dem',
      tiles: [url(pack.archives.dem)],
      encoding: 'terrarium',
      tileSize: 256,
      bounds,
      minzoom: zooms.dem[0],
      maxzoom: zooms.dem[1],
      attribution: pack.manifest.attribution?.dem ?? 'DTM 10 m © Kartverket',
    });
    m.addLayer(
      {
        id: 'hillshade-pack',
        type: 'hillshade',
        source: 'dem-pack',
        paint: { 'hillshade-exaggeration': 0.35 },
        layout: { visibility: pack.manifest.hillshade === false ? 'none' : 'visible' },
      },
      'hillshade',
    );
    setDemProvider({
      id: `pack:${pack.manifest.id}`,
      maxZoom: zooms.dem[1],
      tile: async (z, x, y, signal) => (await pack.archives.dem.getZxy(z, x, y, signal))?.data,
    });
    analysis = { maxzoom: zooms.dem[1], bounds };
  } else {
    setDemProvider(onlineDem);
  }

  m.addSource('slope', {
    type: 'raster',
    tiles: [`whitelark-slope://{z}/{x}/{y}?s=${scalesVersion()}`],
    tileSize: size,
    ...analysis,
  });
  m.addSource('danger', {
    type: 'raster',
    tiles: [`whitelark-danger://{z}/{x}/{y}?v=${dangerContext.version}`],
    tileSize: size,
    ...analysis,
  });
  m.addSource('filter', {
    type: 'raster',
    tiles: [`whitelark-filter://{z}/{x}/{y}?v=${filterContext.version}`],
    tileSize: size,
    ...analysis,
  });
  m.addSource('field-terrain', {
    type: 'raster',
    tiles: [`whitelark-field://{z}/{x}/{y}?v=${fieldContext.version}`],
    tileSize: size,
    ...analysis,
  });
  m.addSource('aspect', {
    type: 'raster',
    tiles: [`whitelark-aspect://{z}/{x}/{y}?s=${scalesVersion()}`],
    tileSize: size,
    ...analysis,
  });
  m.addSource('sun', {
    type: 'raster',
    tiles: [`whitelark-sun://{z}/{x}/{y}?t=${sunContext.time}&m=${sunContext.model}&v=${sunContext.version}`],
    tileSize: size,
    ...analysis,
    maxzoom: Math.min(analysis.maxzoom, 14),
  });
  m.addLayer(
    { id: 'sun', type: 'raster', source: 'sun', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0 } },
    'regions-fill',
  );
  m.addLayer(
    { id: 'field-terrain', type: 'raster', source: 'field-terrain', paint: { 'raster-fade-duration': 0 } },
    'regions-fill',
  );
  m.addLayer(
    {
      id: 'aspect',
      type: 'raster',
      source: 'aspect',
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.7, 'raster-resampling': 'nearest' },
    },
    'regions-fill',
  );
  m.addLayer(
    { id: 'slope', type: 'raster', source: 'slope', paint: { 'raster-opacity': 0.75, 'raster-resampling': 'nearest' } },
    'regions-fill',
  );
  m.addLayer(
    {
      id: 'danger',
      type: 'raster',
      source: 'danger',
      paint: { 'raster-opacity': 0.7, 'raster-resampling': 'nearest' },
    },
    'regions-fill',
  );
  m.addLayer(
    {
      id: 'filter',
      type: 'raster',
      source: 'filter',
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.7, 'raster-resampling': 'nearest' },
    },
    'regions-fill',
  );
}
