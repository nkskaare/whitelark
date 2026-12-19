// Base map providers as data, like the data sources: adding a country or a map style is one entry here.
// The picker shows the providers whose coverage meets the map view; the map engine reads `tiles`. "Topo" and "Topo grey"
// are each country's own map where it has one (Kartverket in Norway, swisstopo in Switzerland), stacked over an open
// map for everywhere else; a single map can still be picked by name.
import type { BBox } from './domain';
import type { TileSource } from './tileSources';

export type BasemapKind = 'topo' | 'grey' | 'winter' | 'satellite';

/** The picker's main choice, in its order; each kind's maps follow, by source (the first is the kind's default). */
export const BASEMAP_KINDS: { id: BasemapKind; name: string; note: string }[] = [
  { id: 'topo', name: 'Topo', note: 'A topographic map: the national map where there is one' },
  { id: 'grey', name: 'Grey', note: 'A topographic map in greyscale: weather colours stand out' },
  { id: 'winter', name: 'Winter', note: 'A winter map, with ski and snowshoe routes' },
  { id: 'satellite', name: 'Satellite', note: 'Imagery' },
];

export type BasemapProvider = {
  id: string;
  name: string;
  /** In the picker under its kind: the source's name ("Kartverket"), or "Auto" for a stack of national maps. */
  label: string;
  kind: BasemapKind;
  /** Where it has data. The picker hides providers that don't cover the area. */
  coverage: BBox[];
  /** Where the tiles exist: none are asked for outside it. */
  bounds?: BBox;
  /** None for a stack: its maps are in `under`. `cache`: the name it goes by in our tile cache (tileSources.ts). */
  tiles?: TileSource;
  attribution: string;
  /** Draw our hillshade on top (topo maps without their own relief). Off for imagery. */
  hillshade: boolean;
  /** Possible to put in an offline pack (technically; licences aside in the POC). */
  packable: boolean;
  /**
   * Maps drawn underneath, bottom first, showing where the ones above are empty: Kartverket's tiles are empty outside
   * Norway, swisstopo's outside a box around Switzerland, so an open map fills the rest. `saturation` (−1 grey … 0 as
   * drawn) calms a map's colours to match the ones above.
   */
  under?: { id: string; saturation?: number }[];
  /** The region (sources.ts) whose whole land the map fills: a map underneath it is skipped there (no download). */
  fills?: string;
  /**
   * Where the map is drawn in a stack of national maps (Auto, as one of its `under`): inside this region's outline,
   * grown by `growKm` (shrunk, when negative). Picked by name, a map is drawn wherever it has tiles. Where two
   * countries meet, the favoured map lies above and is grown past its border, the other below it, so no place between
   * them is left to neither (a test in basemaps.test.ts walks the border). A map whose tiles are blank past its border
   * is shrunk. Shrink less than MapView's FILL_MARGIN_KM (3 km), or a map underneath is skipped where this one isn't.
   */
  area?: { region: string; growKm: number };
  /** Transparent layers drawn on top, in order: route networks (the winter map's ski and snowshoe routes). */
  over?: { name: string; tiles: TileSource }[];
  /** Needs an API key we don't have yet: listed as an example of scaling out, not selectable. */
  needsKey?: boolean;
  note?: string;
};

const WORLD: BBox = { south: -85, west: -180, north: 85, east: 180 };
const NORWAY: BBox = { south: 57.9, west: 4.0, north: 71.3, east: 31.2 };
const SVALBARD: BBox = { south: 74.0, west: 10.0, north: 81.0, east: 34.0 };
const SWITZERLAND: BBox = { south: 45.8, west: 5.9, north: 47.9, east: 10.6 };
const SWEDEN: BBox = { south: 55.3, west: 10.9, north: 69.1, east: 24.2 };
const AUSTRIA: BBox = { south: 46.3, west: 9.5, north: 49.1, east: 17.2 };
/**
 * Where swisstopo's maps are drawn: Switzerland's box. Its tiles reach further (5.1–11.5° E, 45.4–48.2° N, into
 * Bavaria and Tyrol); drawn that far, its edge with OpenTopoMap ran through Innsbruck. In Auto, only Switzerland and
 * Liechtenstein, and a few km past their border (SWISS_AREA).
 */
const SWISSTOPO_TILES = SWITZERLAND;
/**
 * swisstopo's maps in Auto: Switzerland's outline (with Liechtenstein), grown by 5 km, and above the Austrian maps.
 * swisstopo draws its neighbours as fully as Switzerland, so where it and an Austrian map meet, swisstopo is favoured:
 * it takes the first 5 km of Austria. That also covers the slivers between the two outlines and Natural Earth's
 * errors there (its Liechtenstein lacks the north: Ruggell, Schellenberg and Mauren are in Austria by its outline).
 */
const SWISS_AREA = { region: 'ch', growKm: 5 };
/**
 * BEV's map and basemap.at's in Auto: Austria's outline, shrunk by 1.5 km. Past the border, BEV's sheets are empty and
 * basemap.at's white, and Natural Earth's border is off by a kilometre or more in places: the map under them shows
 * the last stretch instead (OpenTopoMap along Germany, Italy and the east; along Switzerland, swisstopo is on top).
 */
const AUSTRIAN_AREA = { region: 'at', growKm: -1.5 };

const swisstopo = (layer: string, ext = 'jpeg') => `https://wmts.geo.admin.ch/1.0.0/ch.${layer.includes('karto') ? '' : 'swisstopo.'}${layer}/default/current/3857/{z}/{x}/{y}.${ext}`;
const kartverket = (layer: string) => `https://cache.kartverket.no/v1/wmts/1.0.0/${layer}/default/webmercator/{z}/{y}/{x}.png`;

export const BASEMAPS: BasemapProvider[] = [
  {
    id: 'topo', name: 'Topo', label: 'Auto', kind: 'topo', coverage: [WORLD], attribution: 'Each country\'s own map, OpenTopoMap elsewhere',
    hillshade: true, packable: false,
    under: [{ id: 'opentopomap', saturation: -0.5 }, { id: 'basemap-at' }, { id: 'bev' }, { id: 'swisstopo' }, { id: 'kartverket' }],
    note: 'The national map where there is one: Kartverket in Norway, swisstopo in Switzerland, BEV in Austria (basemap.at where BEV has no tiles, as below zoom 8); OpenTopoMap elsewhere',
  },
  {
    id: 'grey', name: 'Topo grey', label: 'Auto', kind: 'grey', coverage: [WORLD], attribution: 'Each country\'s own map, OpenTopoMap elsewhere',
    hillshade: true, packable: false,
    under: [{ id: 'opentopomap', saturation: -1 }, { id: 'basemap-at-grey' }, { id: 'bev', saturation: -1 }, { id: 'swisstopo-grey' }, { id: 'kartverket-greyscale' }],
    note: 'Greyscale: weather colours stand out. The national map where there is one',
  },
  {
    id: 'kartverket', name: 'Kartverket', label: 'Kartverket', kind: 'topo', coverage: [NORWAY, SVALBARD],
    tiles: { url: kartverket('topo'), tileSize: 256, maxzoom: 18 },
    attribution: '© Kartverket', hillshade: true, packable: true, fills: 'no', under: [{ id: 'opentopomap', saturation: -0.5 }],
    note: 'Norway\'s topo map only',
  },
  {
    id: 'kartverket-greyscale', name: 'Kartverket grey', label: 'Kartverket', kind: 'grey', coverage: [NORWAY, SVALBARD],
    tiles: { url: kartverket('topograatone'), tileSize: 256, maxzoom: 18 },
    attribution: '© Kartverket', hillshade: true, packable: true, fills: 'no', under: [{ id: 'opentopomap', saturation: -1 }],
    note: 'Norway\'s topo map only, greyscale',
  },
  {
    // Open, everywhere: under Kartverket outside Norway, and a map of its own. Its tile policy asks for light use
    // and no bulk downloads, so it is not packed.
    id: 'opentopomap', name: 'OpenTopoMap', label: 'OpenTopoMap', kind: 'topo', coverage: [WORLD],
    tiles: { url: 'https://tile.opentopomap.org/{z}/{x}/{y}.png', tileSize: 256, maxzoom: 17, cache: 'opentopomap' },
    attribution: 'Map: © OpenStreetMap contributors, SRTM · style © OpenTopoMap (CC BY-SA)', hillshade: false, packable: false,
    note: 'Open topo map for everywhere; Kartverket is finer in Norway',
  },
  {
    id: 'satellite', name: 'Satellite', label: 'Auto', kind: 'satellite', coverage: [WORLD], attribution: 'Each country\'s own imagery, Esri elsewhere',
    hillshade: false, packable: false, under: [{ id: 'esri-imagery' }, { id: 'basemap-ortho' }],
    note: 'The national imagery where there is one: basemap.at in Austria; Esri elsewhere',
  },
  {
    id: 'esri-imagery', name: 'Esri imagery', label: 'Esri', kind: 'satellite', coverage: [WORLD],
    tiles: { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', tileSize: 256, maxzoom: 19 },
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics', hillshade: false, packable: true,
    note: 'High resolution; free for development only',
  },
  {
    id: 's2-cloudless', name: 'Sentinel-2', label: 'Sentinel-2', kind: 'satellite', coverage: [WORLD],
    tiles: { url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg', tileSize: 256, maxzoom: 14 },
    attribution: 'Sentinel-2 cloudless 2024 © EOX (Copernicus data)', hillshade: false, packable: true,
    note: '10 m, summer mosaic: good overview, blurry close up',
  },
  // Other countries' national maps, by name. Hidden where they don't cover. swisstopo's maps have their own relief.
  {
    id: 'swisstopo', name: 'swisstopo', label: 'swisstopo', kind: 'topo', coverage: [SWITZERLAND], bounds: SWISSTOPO_TILES,
    tiles: { url: swisstopo('pixelkarte-farbe'), tileSize: 256, maxzoom: 18, cache: 'swisstopo-farbe' }, fills: 'ch', area: SWISS_AREA,
    attribution: '© swisstopo', hillshade: false, packable: true, note: 'Switzerland\'s topo map only',
  },
  {
    id: 'swisstopo-grey', name: 'swisstopo grey', label: 'swisstopo', kind: 'grey', coverage: [SWITZERLAND], bounds: SWISSTOPO_TILES,
    tiles: { url: swisstopo('pixelkarte-grau'), tileSize: 256, maxzoom: 18, cache: 'swisstopo-grau' }, fills: 'ch', area: SWISS_AREA,
    attribution: '© swisstopo', hillshade: false, packable: true, note: 'Switzerland\'s topo map only, greyscale',
  },
  {
    // The winter edition of the national map (snow-covered look, cable cars and lifts) with the ski and snowshoe routes
    // swisstopo publishes with the Swiss Alpine Club SAC, drawn over it. Online only: offline it exists as 1:25 000
    // sheets in the Swiss grid (`landeskarte-farbe_winter_25`) and the routes as a GeoPackage, not as web tiles.
    id: 'swisstopo-winter', name: 'swisstopo winter', label: 'swisstopo', kind: 'winter', coverage: [SWITZERLAND], bounds: SWISSTOPO_TILES,
    tiles: { url: swisstopo('pixelkarte-farbe-winter'), tileSize: 256, maxzoom: 18, cache: 'swisstopo-winter' },
    under: [{ id: 'opentopomap', saturation: -0.5 }],
    over: [
      { name: 'Snowshoe routes', tiles: { url: swisstopo('swisstopo-karto.schneeschuhrouten', 'png'), tileSize: 256, maxzoom: 17, cache: 'swisstopo-schneeschuhrouten' } },
      { name: 'Ski routes', tiles: { url: swisstopo('swisstopo-karto.skitouren', 'png'), tileSize: 256, maxzoom: 17, cache: 'swisstopo-skitouren' } },
    ],
    attribution: '© swisstopo, routes with SAC', hillshade: false, packable: false,
    note: 'Switzerland\'s winter map, with ski routes (blue dashes) and snowshoe routes (green). Online only',
  },
  {
    // Austria's national map from BEV (CC BY 4.0): the 1:250 000 (KM250-R) to zoom 12, the 1:50 000 (KM50-R, the ÖK 50)
    // from 13, where its text gets readable. Cut into one tile file by pipeline/packs/build_bev_map.py and served by
    // our tile service only (`own:`). Relief drawn in. Grey: the same tiles, drawn grey. Never counted as filling the
    // map under it: a tile service without the file (not built yet) answers 404, and OpenTopoMap must show then.
    id: 'bev', name: 'BEV', label: 'BEV', kind: 'topo', coverage: [AUSTRIA], bounds: AUSTRIA,
    tiles: { url: 'own:bev-oek', tileSize: 256, minzoom: 8, maxzoom: 15, cache: 'bev-oek' }, area: AUSTRIAN_AREA,
    attribution: '© BEV (CC BY 4.0)', hillshade: false, packable: false,
    under: [{ id: 'opentopomap', saturation: -0.5 }, { id: 'basemap-at' }],
    note: 'Austria\'s national map: 1:250 000, and 1:50 000 from zoom 13; basemap.at where BEV has no tiles',
  },
  {
    id: 'bev-grey', name: 'BEV grey', label: 'BEV', kind: 'grey', coverage: [AUSTRIA], attribution: '© BEV (CC BY 4.0)',
    hillshade: false, packable: false, under: [{ id: 'opentopomap', saturation: -1 }, { id: 'basemap-at-grey' }, { id: 'bev', saturation: -1 }],
    note: 'Austria\'s national map, greyscale',
  },
  {
    // Austria's open web map (CC BY 4.0, credit basemap.at), under BEV: it has every zoom, BEV only 8 to 15, and only
    // where our tile service has BEV's file (not on a machine that hasn't built it). No contour lines; streets, paths,
    // names, rock and glacier. The sharp version (512 px tiles drawn at 256). White outside Austria: kept to it (`area`).
    id: 'basemap-at', name: 'basemap.at', label: 'basemap.at', kind: 'topo', coverage: [AUSTRIA], bounds: AUSTRIA,
    tiles: { url: 'https://mapsneu.wien.gv.at/basemap/bmaphidpi/normal/google3857/{z}/{y}/{x}.jpeg', tileSize: 256, maxzoom: 19, cache: 'basemap-hidpi' },
    area: AUSTRIAN_AREA, fills: 'at', attribution: 'Map: basemap.at (CC BY 4.0)', hillshade: true, packable: true,
    under: [{ id: 'opentopomap', saturation: -0.5 }], note: 'Austria\'s open web map: streets, paths and names, no contour lines',
  },
  {
    id: 'basemap-at-grey', name: 'basemap.at grey', label: 'basemap.at', kind: 'grey', coverage: [AUSTRIA], bounds: AUSTRIA,
    tiles: { url: 'https://mapsneu.wien.gv.at/basemap/bmapgrau/normal/google3857/{z}/{y}/{x}.png', tileSize: 256, maxzoom: 19, cache: 'basemap-grau' },
    area: AUSTRIAN_AREA, fills: 'at', attribution: 'Map: basemap.at (CC BY 4.0)', hillshade: true, packable: true,
    under: [{ id: 'opentopomap', saturation: -1 }], note: 'Austria\'s open web map in grey, no contour lines',
  },
  {
    // Austria's open base map (CC BY 4.0, credit basemap.at): only its orthophoto, 30 cm, the best of its layers for
    // us. Tiles are 404 outside Austria, so the imagery under shows through.
    id: 'basemap-ortho', name: 'basemap.at orthophoto', label: 'basemap.at', kind: 'satellite', coverage: [AUSTRIA], bounds: AUSTRIA,
    tiles: { url: 'https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg', tileSize: 256, maxzoom: 19, cache: 'basemap-ortho' },
    attribution: 'Imagery: basemap.at', hillshade: false, packable: true, fills: 'at', under: [{ id: 'esri-imagery' }],
    note: 'Austria\'s aerial photos, 30 cm',
  },
  {
    id: 'lantmateriet-topowebb', name: 'Lantmäteriet', label: 'Lantmäteriet', kind: 'topo', coverage: [SWEDEN],
    tiles: { url: 'https://api.lantmateriet.se/open/topowebb-ccby/v1/wmts/token/{key}/1.0.0/topowebb/default/3857/{z}/{y}/{x}.png', tileSize: 256, maxzoom: 17 },
    attribution: '© Lantmäteriet', hillshade: true, packable: true, needsKey: true,
    note: 'Topowebb, the base of the Swedish Tourist Association maps. Needs a free API key.',
  },
];

export const DEFAULT_BASEMAP = 'topo';

/** Ids saved by older versions: Kartverket's maps were "Topo" and "Topo grey", now the national maps everywhere. */
export const RENAMED_BASEMAPS: Record<string, string> = { 'kartverket-topo': 'topo', 'kartverket-grey': 'grey' };

const meets = (a: BBox, b: BBox) => a.west < b.east && b.west < a.east && a.south < b.north && b.south < a.north;

/** Providers usable for an area: covering it, and not waiting for a key. */
export const basemapsFor = (area: BBox) => BASEMAPS.filter((p) => !p.needsKey && p.coverage.some((c) => meets(c, area)));

export const basemap = (id: string) => BASEMAPS.find((p) => p.id === id) ?? BASEMAPS.find((p) => p.id === DEFAULT_BASEMAP)!;
