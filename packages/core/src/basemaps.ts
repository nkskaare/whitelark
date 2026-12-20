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
  /** None for a stack: its maps are in `under`. A provider's tiles, or one of our prebuilt sets (tileSources.ts). */
  tiles?: TileSource;
  attribution: string;
  /** Draw our hillshade on top (topo maps without their own relief). Off for imagery. */
  hillshade: boolean;
  /**
   * May go in an offline pack: its terms allow tiles kept on a device, and we may fetch a box of them
   * (docs/PLAN-packs.md, decision B). OpenTopoMap's terms forbid bulk downloads; Esri's imagery is for development
   * only. A stack (Auto) is packable when some of its maps are; a pack keeps only those.
   */
  packable: boolean;
  /** Where a pack reads the map's tiles, when not from `tiles`: swisstopo's own archive, as its terms ask. */
  packTiles?: TileSource;
  /**
   * Maps drawn underneath, bottom first, showing where the ones above are empty: Kartverket's tiles are empty outside
   * Norway, swisstopo's outside a box around Switzerland, so an open map fills the rest. `saturation` (−1 grey … 0 as
   * drawn) calms a map's colours to match the ones above.
   */
  under?: { id: string; saturation?: number }[];
  /** The shape (shapes.ts) whose whole land the map fills: a map underneath it is skipped there (no download). */
  fills?: string;
  /**
   * The map's footprint in a stack of national maps (Auto, as one of its `under`; docs/PLAN-footprints.md): it is
   * drawn inside this shape (a country, shapes.ts), grown by `growKm` (shrunk, when negative). Picked by name, a map is drawn wherever it has tiles. Where two
   * countries meet, the favoured map lies above and is grown past its border, the other below it, so no place between
   * them is left to neither (a test in basemaps.test.ts walks the border). A map whose tiles are blank past its border
   * is shrunk. Shrink less than MapView's FILL_MARGIN_KM (3 km), or a map underneath is skipped where this one isn't.
   */
  footprint?: { shape: string; growKm: number };
  /** Only a layer of other maps (IGN's contour lines over Plan IGN): not offered on its own in the picker. */
  layerOnly?: boolean;
  /** Transparent layers drawn on top, in order: route networks (the winter map's ski and snowshoe routes). */
  over?: { name: string; tiles: TileSource }[];
  note?: string;
};

const WORLD: BBox = { south: -85, west: -180, north: 85, east: 180 };
const NORWAY: BBox = { south: 57.9, west: 4.0, north: 71.3, east: 31.2 };
const SVALBARD: BBox = { south: 74.0, west: 10.0, north: 81.0, east: 34.0 };
const SWITZERLAND: BBox = { south: 45.8, west: 5.9, north: 47.9, east: 10.6 };
const AUSTRIA: BBox = { south: 46.3, west: 9.5, north: 49.1, east: 17.2 };
/** Mainland France and Corsica. */
const FRANCE: BBox = { south: 41.3, west: -5.2, north: 51.1, east: 9.6 };
/**
 * Where swisstopo's maps are drawn: Switzerland's box. Its tiles reach further (5.1–11.5° E, 45.4–48.2° N, into
 * Bavaria and Tyrol); drawn that far, its edge with OpenTopoMap ran through Innsbruck. In Auto, only Switzerland and
 * Liechtenstein, and a few km past their border (SWISS_FOOTPRINT).
 */
const SWISSTOPO_TILES = SWITZERLAND;
/**
 * swisstopo's maps in Auto: Switzerland's outline (with Liechtenstein), grown by 2 km, and above its neighbours' maps
 * (BEV, IGN, IGMI). Each country gets its own map; along the borders swisstopo, which draws its neighbours as fully
 * as Switzerland, is favoured: it takes the first 2 km past the border. That meets the Austrian maps (which stop
 * 1.5 km short of Austria's border), and covers the slivers between two outlines and Natural Earth's errors there (its
 * Liechtenstein lacks the north: Ruggell, Schellenberg and Mauren are in Austria by its outline).
 */
const SWISS_FOOTPRINT = { shape: 'ch', growKm: 2 };
/**
 * BEV's map and basemap.at's in Auto: Austria's outline, shrunk by 1.5 km. Past the border, BEV's sheets are empty and
 * basemap.at's white, and Natural Earth's border is off by a kilometre or more in places: the map under them shows
 * the last stretch instead (OpenTopoMap along Germany, Italy and the east; along Switzerland, swisstopo is on top).
 */
const AUSTRIAN_FOOTPRINT = { shape: 'at', growKm: -1.5 };
/**
 * IGN's maps in Auto: France's outline (with Monaco), grown by 1 km, under swisstopo (which takes the first 2 km past
 * the Swiss border) and above IGMI. Plan IGN draws its neighbours faintly, IGMI's tiles are white past Italy: so IGN
 * takes the slivers between France's and Italy's outlines (each simplified on its own) and 1 km of Italy.
 */
const FRENCH_FOOTPRINT = { shape: 'fr', growKm: 1 };
/** IGMI's map in Auto: Italy's outline (with San Marino and the Vatican); past it IGMI's tiles are white. */
const ITALIAN_FOOTPRINT = { shape: 'it', growKm: 0 };
/** Italy, with Sicily and Sardinia. */
const ITALY: BBox = { south: 35.4, west: 6.6, north: 47.1, east: 18.6 };
/**
 * IGMI's map ("Bart on Let", from its national database DBSN; CC BY 4.0), through our Worker: IGMI sends no CORS
 * header. `key=4243` is the layer's number in IGMI's public WMTS template, the same for everyone, not a secret.
 */
const IGMI_TILES = {
  relay: 'igmi',
  upstream: 'https://igmi.esercito.difesa.it/porta-magna/wmts/xyz/?iz={z}&ix={x}&iy={y}&key=4243',
  tileSize: 256,
  minzoom: 2,
  maxzoom: 16,
};
/** A layer of IGN's open WMTS (the Géoplateforme): no key, CORS open, no rate limit (cartes.gouv.fr). */
const ign = (layer: string, format = 'image/png') =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=${format}`;

const swisstopo = (layer: string, ext = 'jpeg') =>
  `https://wmts.geo.admin.ch/1.0.0/ch.${layer.includes('karto') ? '' : 'swisstopo.'}${layer}/default/current/3857/{z}/{x}/{y}.${ext}`;
/** swisstopo's maps as one PMTiles file each, from its download service (data.geo.admin.ch): for offline use. */
const swisstopoArchive = (layer: string) =>
  `https://data.geo.admin.ch/ch.swisstopo.${layer}/${layer}/ch.swisstopo.${layer}_3857_0.5.pmtiles`;
const kartverket = (layer: string) =>
  `https://cache.kartverket.no/v1/wmts/1.0.0/${layer}/default/webmercator/{z}/{y}/{x}.png`;

export const BASEMAPS: BasemapProvider[] = [
  {
    id: 'topo',
    name: 'Topo',
    label: 'Auto',
    kind: 'topo',
    coverage: [WORLD],
    attribution: "Each country's own map, OpenTopoMap elsewhere",
    hillshade: true,
    packable: true,
    under: [
      { id: 'opentopomap', saturation: -0.5 },
      { id: 'basemap-at' },
      { id: 'bev' },
      { id: 'igmi' },
      { id: 'ign' },
      { id: 'ign-contours' },
      { id: 'swisstopo' },
      { id: 'kartverket' },
    ],
    note: 'The national map where there is one: Kartverket in Norway, swisstopo in Switzerland, BEV in Austria (basemap.at where BEV has no tiles, as below zoom 8), IGN in France, IGMI in Italy; OpenTopoMap elsewhere',
  },
  {
    id: 'grey',
    name: 'Topo grey',
    label: 'Auto',
    kind: 'grey',
    coverage: [WORLD],
    attribution: "Each country's own map, OpenTopoMap elsewhere",
    hillshade: true,
    packable: true,
    under: [
      { id: 'opentopomap', saturation: -1 },
      { id: 'basemap-at-grey' },
      { id: 'bev', saturation: -1 },
      { id: 'igmi', saturation: -1 },
      { id: 'ign', saturation: -1 },
      { id: 'ign-contours' },
      { id: 'swisstopo-grey' },
      { id: 'kartverket-greyscale' },
    ],
    note: 'Greyscale: weather colours stand out. The national map where there is one',
  },
  {
    id: 'kartverket',
    name: 'Kartverket',
    label: 'Kartverket',
    kind: 'topo',
    coverage: [NORWAY, SVALBARD],
    tiles: { url: kartverket('topo'), tileSize: 256, maxzoom: 18 },
    attribution: '© Kartverket',
    hillshade: true,
    packable: true,
    fills: 'no',
    under: [{ id: 'opentopomap', saturation: -0.5 }],
    note: "Norway's topo map only",
  },
  {
    id: 'kartverket-greyscale',
    name: 'Kartverket grey',
    label: 'Kartverket',
    kind: 'grey',
    coverage: [NORWAY, SVALBARD],
    tiles: { url: kartverket('topograatone'), tileSize: 256, maxzoom: 18 },
    attribution: '© Kartverket',
    hillshade: true,
    packable: true,
    fills: 'no',
    under: [{ id: 'opentopomap', saturation: -1 }],
    note: "Norway's topo map only, greyscale",
  },
  {
    // Open, everywhere: under Kartverket outside Norway, and a map of its own. Its tile policy asks for light use
    // and no bulk downloads, so it is not packed.
    id: 'opentopomap',
    name: 'OpenTopoMap',
    label: 'OpenTopoMap',
    kind: 'topo',
    coverage: [WORLD],
    tiles: { url: 'https://tile.opentopomap.org/{z}/{x}/{y}.png', tileSize: 256, maxzoom: 17 },
    attribution: 'Map: © OpenStreetMap contributors, SRTM · style © OpenTopoMap (CC BY-SA)',
    hillshade: false,
    packable: false,
    note: 'Open topo map for everywhere; Kartverket is finer in Norway',
  },
  {
    id: 'satellite',
    name: 'Satellite',
    label: 'Auto',
    kind: 'satellite',
    coverage: [WORLD],
    attribution: "Each country's own imagery, Esri elsewhere",
    hillshade: false,
    packable: true,
    under: [{ id: 'esri-imagery' }, { id: 'basemap-ortho' }, { id: 'ign-ortho' }],
    note: 'The national imagery where there is one: basemap.at in Austria; Esri elsewhere',
  },
  {
    id: 'esri-imagery',
    name: 'Esri imagery',
    label: 'Esri',
    kind: 'satellite',
    coverage: [WORLD],
    tiles: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      tileSize: 256,
      maxzoom: 19,
    },
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    hillshade: false,
    packable: false,
    note: 'High resolution; free for development only',
  },
  {
    id: 's2-cloudless',
    name: 'Sentinel-2',
    label: 'Sentinel-2',
    kind: 'satellite',
    coverage: [WORLD],
    tiles: {
      url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg',
      tileSize: 256,
      maxzoom: 14,
    },
    attribution: 'Sentinel-2 cloudless 2024 © EOX (Copernicus data)',
    hillshade: false,
    packable: true,
    note: '10 m, summer mosaic: good overview, blurry close up',
  },
  // Other countries' national maps, by name. Hidden where they don't cover. swisstopo's maps have their own relief.
  {
    id: 'swisstopo',
    name: 'swisstopo',
    label: 'swisstopo',
    kind: 'topo',
    coverage: [SWITZERLAND],
    bounds: SWISSTOPO_TILES,
    tiles: { url: swisstopo('pixelkarte-farbe'), tileSize: 256, maxzoom: 18 },
    packTiles: { pmtiles: swisstopoArchive('pixelkarte-farbe'), tileSize: 256, maxzoom: 18 },
    fills: 'ch',
    footprint: SWISS_FOOTPRINT,
    attribution: '© swisstopo',
    hillshade: false,
    packable: true,
    note: "Switzerland's topo map only",
  },
  {
    id: 'swisstopo-grey',
    name: 'swisstopo grey',
    label: 'swisstopo',
    kind: 'grey',
    coverage: [SWITZERLAND],
    bounds: SWISSTOPO_TILES,
    tiles: { url: swisstopo('pixelkarte-grau'), tileSize: 256, maxzoom: 18 },
    packTiles: { pmtiles: swisstopoArchive('pixelkarte-grau'), tileSize: 256, maxzoom: 18 },
    fills: 'ch',
    footprint: SWISS_FOOTPRINT,
    attribution: '© swisstopo',
    hillshade: false,
    packable: true,
    note: "Switzerland's topo map only, greyscale",
  },
  {
    // The winter edition of the national map (snow-covered look, cable cars and lifts) with the ski and snowshoe routes
    // swisstopo publishes with the Swiss Alpine Club SAC, drawn over it. Online only: offline it exists as 1:25 000
    // sheets in the Swiss grid (`landeskarte-farbe_winter_25`) and the routes as a GeoPackage, not as web tiles.
    id: 'swisstopo-winter',
    name: 'swisstopo winter',
    label: 'swisstopo',
    kind: 'winter',
    coverage: [SWITZERLAND],
    bounds: SWISSTOPO_TILES,
    tiles: { url: swisstopo('pixelkarte-farbe-winter'), tileSize: 256, maxzoom: 18 },
    under: [{ id: 'opentopomap', saturation: -0.5 }],
    over: [
      {
        name: 'Snowshoe routes',
        tiles: { url: swisstopo('swisstopo-karto.schneeschuhrouten', 'png'), tileSize: 256, maxzoom: 17 },
      },
      { name: 'Ski routes', tiles: { url: swisstopo('swisstopo-karto.skitouren', 'png'), tileSize: 256, maxzoom: 17 } },
    ],
    attribution: '© swisstopo, routes with SAC',
    hillshade: false,
    packable: false,
    note: "Switzerland's winter map, with ski routes (blue dashes) and snowshoe routes (green). Online only",
  },
  {
    // Austria's national map from BEV (CC BY 4.0): the 1:250 000 (KM250-R) to zoom 12, the 1:50 000 (KM50-R, the ÖK 50)
    // from 13, where its text gets readable. Cut into one tile set by pipeline/packs/build_bev_map.py, hosted by us
    // (docs/PLAN-tilesets.md). Relief drawn in. Grey: the same tiles, drawn grey. Never counted as filling the map under
    // it: where the tile set can't be reached, basemap.at must show.
    id: 'bev',
    name: 'BEV',
    label: 'BEV',
    kind: 'topo',
    coverage: [AUSTRIA],
    bounds: AUSTRIA,
    tiles: { tileset: 'bev-oek', tileSize: 256, minzoom: 8, maxzoom: 15 },
    footprint: AUSTRIAN_FOOTPRINT,
    attribution: '© BEV (CC BY 4.0)',
    hillshade: false,
    packable: true,
    under: [{ id: 'opentopomap', saturation: -0.5 }, { id: 'basemap-at' }],
    note: "Austria's national map: 1:250 000, and 1:50 000 from zoom 13; basemap.at where BEV has no tiles",
  },
  {
    id: 'bev-grey',
    name: 'BEV grey',
    label: 'BEV',
    kind: 'grey',
    coverage: [AUSTRIA],
    attribution: '© BEV (CC BY 4.0)',
    hillshade: false,
    packable: true,
    under: [{ id: 'opentopomap', saturation: -1 }, { id: 'basemap-at-grey' }, { id: 'bev', saturation: -1 }],
    note: "Austria's national map, greyscale",
  },
  {
    // Austria's open web map (CC BY 4.0, credit basemap.at), under BEV: it has every zoom, BEV only 8 to 15, and only
    // where our tile set can be reached. No contour lines; streets, paths,
    // names, rock and glacier. The sharp version (512 px tiles drawn at 256). White outside Austria: kept to it (`footprint`).
    id: 'basemap-at',
    name: 'basemap.at',
    label: 'basemap.at',
    kind: 'topo',
    coverage: [AUSTRIA],
    bounds: AUSTRIA,
    tiles: {
      url: 'https://mapsneu.wien.gv.at/basemap/bmaphidpi/normal/google3857/{z}/{y}/{x}.jpeg',
      tileSize: 256,
      maxzoom: 19,
    },
    footprint: AUSTRIAN_FOOTPRINT,
    fills: 'at',
    attribution: 'Map: basemap.at (CC BY 4.0)',
    hillshade: true,
    packable: true,
    under: [{ id: 'opentopomap', saturation: -0.5 }],
    note: "Austria's open web map: streets, paths and names, no contour lines",
  },
  {
    id: 'basemap-at-grey',
    name: 'basemap.at grey',
    label: 'basemap.at',
    kind: 'grey',
    coverage: [AUSTRIA],
    bounds: AUSTRIA,
    tiles: {
      url: 'https://mapsneu.wien.gv.at/basemap/bmapgrau/normal/google3857/{z}/{y}/{x}.png',
      tileSize: 256,
      maxzoom: 19,
    },
    footprint: AUSTRIAN_FOOTPRINT,
    fills: 'at',
    attribution: 'Map: basemap.at (CC BY 4.0)',
    hillshade: true,
    packable: true,
    under: [{ id: 'opentopomap', saturation: -1 }],
    note: "Austria's open web map in grey, no contour lines",
  },
  {
    // Austria's open base map (CC BY 4.0, credit basemap.at): only its orthophoto, 30 cm, the best of its layers for
    // us. Tiles are 404 outside Austria, so the imagery under shows through.
    id: 'basemap-ortho',
    name: 'basemap.at orthophoto',
    label: 'basemap.at',
    kind: 'satellite',
    coverage: [AUSTRIA],
    bounds: AUSTRIA,
    tiles: {
      url: 'https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg',
      tileSize: 256,
      maxzoom: 19,
    },
    attribution: 'Imagery: basemap.at',
    hillshade: false,
    packable: true,
    fills: 'at',
    under: [{ id: 'esri-imagery' }],
    note: "Austria's aerial photos, 30 cm",
  },
  {
    // France's general map from IGN (Plan IGN v2, Etalab 2.0 by the Géoplateforme's terms), straight from IGN. Not the
    // 1:25 000 hiking map (SCAN 25 needs a key: docs/PLAN-france.md, question 1). No relief of its own; faint contours,
    // so IGN's contour layer is drawn over it (`ign-contours`). Not in packs until IGN's terms for tiles kept on a
    // device are read (decision I).
    id: 'ign',
    name: 'IGN',
    label: 'IGN',
    kind: 'topo',
    coverage: [FRANCE],
    bounds: FRANCE,
    tiles: { url: ign('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), tileSize: 256, maxzoom: 19 },
    footprint: FRENCH_FOOTPRINT,
    fills: 'fr',
    attribution: '© IGN, Plan IGN (Etalab 2.0)',
    hillshade: true,
    packable: false,
    under: [{ id: 'opentopomap', saturation: -0.5 }],
    over: [
      { name: 'Contour lines', tiles: { url: ign('ELEVATION.CONTOUR.LINE'), tileSize: 256, minzoom: 13, maxzoom: 18 } },
    ],
    note: "France's general map from IGN, with its contour lines",
  },
  {
    // IGN's contour lines with heights, transparent: over Plan IGN in Auto (picked by name, Plan IGN draws them itself).
    id: 'ign-contours',
    name: 'IGN contour lines',
    label: 'IGN',
    kind: 'topo',
    coverage: [FRANCE],
    bounds: FRANCE,
    tiles: { url: ign('ELEVATION.CONTOUR.LINE'), tileSize: 256, minzoom: 13, maxzoom: 18 },
    footprint: FRENCH_FOOTPRINT,
    attribution: '© IGN (Etalab 2.0)',
    hillshade: false,
    packable: false,
    layerOnly: true,
  },
  {
    id: 'ign-grey',
    name: 'IGN grey',
    label: 'IGN',
    kind: 'grey',
    coverage: [FRANCE],
    attribution: '© IGN, Plan IGN (Etalab 2.0)',
    hillshade: true,
    packable: false,
    under: [{ id: 'opentopomap', saturation: -1 }, { id: 'ign', saturation: -1 }, { id: 'ign-contours' }],
    note: "France's general map from IGN, greyscale",
  },
  {
    // IGN's aerial photos (BD ORTHO, Etalab 2.0), over Esri's imagery in Auto.
    id: 'ign-ortho',
    name: 'IGN orthophoto',
    label: 'IGN',
    kind: 'satellite',
    coverage: [FRANCE],
    bounds: FRANCE,
    tiles: { url: ign('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), tileSize: 256, maxzoom: 19 },
    // Past France, IGN serves coarser satellite images: kept to France, over Esri's.
    footprint: FRENCH_FOOTPRINT,
    fills: 'fr',
    attribution: 'Imagery: © IGN, BD ORTHO (Etalab 2.0)',
    hillshade: false,
    packable: false,
    under: [{ id: 'esri-imagery' }],
    note: "France's aerial photos",
  },
  {
    // Italy's topo map from IGMI, the national survey: contour lines, rock, spot heights, paths (docs/PLAN-italy.md, F).
    // Through our Worker (no CORS), cached at the edge. A faint IGM logo is stamped on each tile. Packable: CC BY 4.0,
    // commercial use allowed (IGMI's "Dati di elevato valore" page).
    id: 'igmi',
    name: 'IGMI',
    label: 'IGMI',
    kind: 'topo',
    coverage: [ITALY],
    bounds: ITALY,
    tiles: IGMI_TILES,
    footprint: ITALIAN_FOOTPRINT,
    fills: 'it',
    attribution: '© IGM (CC BY 4.0)',
    hillshade: true,
    packable: true,
    under: [{ id: 'opentopomap', saturation: -0.5 }],
    note: "Italy's map from IGMI, the national survey",
  },
  {
    id: 'igmi-grey',
    name: 'IGMI grey',
    label: 'IGMI',
    kind: 'grey',
    coverage: [ITALY],
    attribution: '© IGM (CC BY 4.0)',
    hillshade: true,
    packable: true,
    under: [
      { id: 'opentopomap', saturation: -1 },
      { id: 'igmi', saturation: -1 },
    ],
    note: "Italy's map from IGMI, greyscale",
  },
];

export const DEFAULT_BASEMAP = 'topo';

/** Ids saved by older versions: Kartverket's maps were "Topo" and "Topo grey", now the national maps everywhere. */
export const RENAMED_BASEMAPS: Record<string, string> = { 'kartverket-topo': 'topo', 'kartverket-grey': 'grey' };

const meets = (a: BBox, b: BBox) => a.west < b.east && b.west < a.east && a.south < b.north && b.south < a.north;

/** Providers usable for an area: covering it, and not waiting for a key. */
export const basemapsFor = (area: BBox) =>
  BASEMAPS.filter((p) => !p.layerOnly && p.coverage.some((c) => meets(c, area)));

export const basemap = (id: string) =>
  BASEMAPS.find((p) => p.id === id) ?? BASEMAPS.find((p) => p.id === DEFAULT_BASEMAP)!;
