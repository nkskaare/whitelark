// The source registry (docs/PLAN-regions.md): what each data source is (the catalog), which ones each region prefers
// for each port, in order (the profiles), and pick(), which says what to use at a place. Data only: the adapters
// implement the sources, and the services and the app create or choose them from here instead of by hand.
//
// Base maps keep their own list with coverage (basemaps.ts); this registry is for the data on top of them.
import type { BBox, LatLon } from './domain';
import type { Activity } from './routeLibrary';
import { countryAt, inShape, shape, shapeBox } from './shapes';

/** What a source fills: one of the ports (ports.ts), split where one port has several roles. */
export type Port =
  | 'weather' //       hourly forecast at the ground (WeatherModelSource, tiled)
  | 'aloft' //         wind on pressure levels (the same models, where they have them)
  | 'dailyWeather' //  daily history of the weather (DailyConditionsSource)
  | 'snowpack' //      daily snow model (DailyConditionsSource)
  | 'uv' //            the day's highest UV index (DailyConditionsSource)
  | 'avalanche' //     avalanche forecasts (AvalancheForecastSource)
  | 'observations' //  field observations (ObservationSource)
  | 'stations' //      weather station networks (StationSource)
  | 'radar' //         precipitation radar (RadarSource)
  | 'places' //        place-name search (PlaceSearch, places.ts), live, through the Worker
  | 'routes' //        ready-made routes (RouteSource, routeLibrary.ts), live, through the Worker
  | 'closed'; //       places to keep out of (ClosedSource, closed.ts), live, through the Worker

/**
 * Where a source has data (docs/PLAN-footprints.md): everywhere, or inside any of `boxes` and in one of `countries`
 * (each place belongs to one country: `countryAt` in shapes.ts), both where both are given.
 */
export type Footprint = 'world' | { boxes?: BBox[]; countries?: string[] };

/** How to get access: open (no key, no sign-up), a key (free, from an account), or by joining a list. */
export type Access = 'open' | 'key' | 'signup';

export type SourceInfo = {
  /** The id used everywhere: a model's id, a daily product's id, or the adapter's id. */
  id: string;
  name: string;
  provider: string;
  ports: Port[];
  footprint: Footprint;
  /** The part of its country a place-name source covers, when not all of it: the search field says so. */
  part?: string;
  /** What a route source's routes are for: the map's switches, and which sources are asked. */
  activities?: Activity[];
  /** Grid spacing in km, for gridded sources: says how fine its weather tiles may go. */
  resolutionKm?: number;
  /** Forecast length in hours, where it has one. */
  horizonH?: number;
  access: Access;
  licence: string;
  attribution: string;
  note?: string;
};

// Boxes. Norway's is the same as the tiles' and the base maps'.
const NORWAY: BBox = { south: 57.9, west: 4.5, north: 71.3, east: 31.3 };
const SVALBARD: BBox = { south: 74.0, west: 10.0, north: 81.0, east: 34.0 };
const SWEDEN: BBox = { south: 55.3, west: 10.9, north: 69.1, east: 24.2 };
const SWITZERLAND: BBox = { south: 45.8, west: 5.9, north: 47.9, east: 10.6 };
const ITALY: BBox = { south: 35.4, west: 6.6, north: 47.1, east: 18.6 };
/** South Tyrol, for its own place names (German, Italian and Ladin). */
const SOUTH_TYROL: BBox = { south: 46.2, west: 10.3, north: 47.1, east: 12.5 };
const FRANCE: BBox = { south: 41.3, west: -5.2, north: 51.1, east: 9.6 };
const AUSTRIA: BBox = { south: 46.3, west: 9.5, north: 49.1, east: 17.2 };
/** Tirol (North and East Tyrol), for its avalanche service's stations. */
const TIROL: BBox = { south: 46.6, west: 10.0, north: 47.8, east: 13.0 };
/** The Euregio's Italian side, South Tyrol and Trentino: Tirol's avalanche bulletin covers them too. */
const EUREGIO_SOUTH: BBox = {
  south: 45.6,
  west: 10.3,
  north: 47.1,
  east: 12.5,
};
/**
 * ICON-CH's domain, a little inside it (the grid is rotated): the Alps from the Massif Central to Slovenia and Vienna.
 * Its east edge runs from 16.4° E (46.3° N) to 16.75° E (49.1° N), probed 2026-12-18: Austria east of 16.3° E (the
 * Vienna basin, Burgenland: no mountains) gets ICON.
 */
const ALPS: BBox = { south: 43.2, west: 1.5, north: 49.5, east: 16.3 };
/** MET Nordic's domain, roughly: the Nordic countries and the Baltic (outside it, Open-Meteo's blend is ECMWF). */
const NORDIC: BBox = { south: 54.5, west: 1.0, north: 71.5, east: 32.0 };

export const SOURCES: SourceInfo[] = [
  // Place names (docs/PLAN-search.md): each country's live search API, asked by the Worker.
  {
    id: 'kartverket-names',
    name: 'Stedsnavn (SSR)',
    provider: 'Kartverket',
    ports: ['places'],
    footprint: { boxes: [NORWAY, SVALBARD], countries: ['no'] },
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: '© Kartverket',
    note: 'Alle stadnamn er henta frå SSR ©Kartverket.',
  },
  {
    id: 'geoadmin-names',
    name: 'swissNAMES3D (geo.admin.ch search)',
    provider: 'swisstopo',
    ports: ['places'],
    footprint: { boxes: [SWITZERLAND], countries: ['ch'] },
    access: 'open',
    licence: 'swisstopo OGD',
    attribution: '© swisstopo',
    note: 'Fair use; the Worker sends a User-Agent with a contact.',
  },
  {
    id: 'tirol-names',
    name: 'Orts- und Flurnamen Tirol',
    provider: 'Land Tirol',
    ports: ['places'],
    footprint: { boxes: [TIROL], countries: ['at'] },
    part: 'Tirol',
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: '© Land Tirol',
    note: 'Austria has no official live search for the whole country.',
  },
  {
    id: 'southtyrol-names',
    name: 'Geographical names of South Tyrol',
    provider: 'Provincia autonoma di Bolzano – Alto Adige',
    ports: ['places'],
    footprint: { boxes: [SOUTH_TYROL], countries: ['it'] },
    part: 'South Tyrol',
    access: 'open',
    licence: 'CC0',
    attribution: 'Autonome Provinz Bozen – Südtirol',
  },
  {
    id: 'igmi-names',
    name: "Toponimi d'Italia",
    provider: 'Istituto Geografico Militare',
    ports: ['places'],
    footprint: { boxes: [ITALY], countries: ['it'] },
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: '© Istituto Geografico Militare',
    note: 'Italian names only: a search on the other languages is too slow there.',
  },
  {
    id: 'ign-names',
    name: 'BD TOPO (Géoplateforme geocoding)',
    provider: 'IGN',
    ports: ['places'],
    footprint: { boxes: [FRANCE], countries: ['fr'] },
    access: 'open',
    licence: 'Licence Ouverte 2.0',
    attribution: '© IGN',
    note: 'At most 50 requests a second per address.',
  },
  // Weather models, all through Open-Meteo.
  {
    id: 'met-nordic',
    name: 'MET Nordic (MEPS)',
    provider: 'MET Norway via Open-Meteo',
    ports: ['weather'],
    footprint: { boxes: [NORDIC] },
    resolutionKm: 1,
    horizonH: 66,
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'MET Norway',
    note: 'Open-Meteo blends it with ECMWF after the first days. No pressure levels: wind aloft from ECMWF.',
  },
  {
    id: 'icon-ch',
    name: 'ICON-CH (MeteoSwiss)',
    provider: 'MeteoSwiss via Open-Meteo',
    ports: ['weather'],
    footprint: { boxes: [ALPS] },
    resolutionKm: 1,
    horizonH: 120,
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'MeteoSwiss',
    note: 'ICON-CH1 (1 km) to +33 h, then ICON-CH2 (2 km) to +5 days. No pressure levels: wind aloft from ICON.',
  },
  {
    id: 'ecmwf',
    name: 'ECMWF IFS',
    provider: 'ECMWF via Open-Meteo',
    ports: ['weather', 'aloft'],
    footprint: 'world',
    resolutionKm: 25,
    horizonH: 240,
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'ECMWF',
  },
  {
    id: 'icon',
    name: 'DWD ICON',
    provider: 'DWD via Open-Meteo',
    ports: ['weather', 'aloft'],
    footprint: 'world',
    resolutionKm: 7,
    horizonH: 180,
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'DWD',
  },
  {
    id: 'gfs',
    name: 'NOAA GFS',
    provider: 'NOAA via Open-Meteo',
    ports: ['weather', 'aloft'],
    footprint: 'world',
    resolutionKm: 25,
    horizonH: 384,
    access: 'open',
    licence: 'public domain',
    attribution: 'NOAA',
  },
  // Daily history and the snow model.
  {
    id: 'met-nordic-daily',
    name: 'MET Nordic, daily',
    provider: 'MET Norway via Open-Meteo',
    ports: ['dailyWeather'],
    footprint: { boxes: [NORDIC], countries: ['no', 'se'] },
    resolutionKm: 1,
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'MET Norway',
  },
  {
    id: 'senorge',
    name: 'seNorge snow model',
    provider: 'NVE / MET Norway',
    ports: ['snowpack'],
    footprint: { boxes: [NORWAY], countries: ['no'] },
    resolutionKm: 1,
    access: 'open',
    licence: 'NLOD',
    attribution: 'NVE, MET Norway',
  },
  {
    id: 'uv-daily',
    name: 'UV index, daily highest',
    provider: 'NOAA GFS via Open-Meteo',
    ports: ['uv'],
    footprint: 'world',
    resolutionKm: 25,
    access: 'open',
    licence: 'public domain',
    attribution: 'NOAA',
  },
  {
    id: 'snowgrid',
    name: 'SNOWGRID',
    provider: 'GeoSphere Austria',
    ports: ['snowpack'],
    footprint: { boxes: [AUSTRIA], countries: ['at'] },
    resolutionKm: 1,
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'GeoSphere Austria',
    note: 'Daily snow depth to yesterday; no forecast.',
  },
  // Avalanche forecasts and observations.
  {
    id: 'varsom',
    name: 'Varsom',
    provider: 'NVE',
    ports: ['avalanche'],
    footprint: { boxes: [NORWAY, SVALBARD], countries: ['no'] },
    access: 'open',
    licence: 'NLOD',
    attribution: 'NVE / Varsom',
  },
  {
    id: 'regobs',
    name: 'Regobs',
    provider: 'NVE',
    ports: ['observations'],
    footprint: { boxes: [NORWAY, SVALBARD, SWEDEN], countries: ['no', 'se'] },
    access: 'open',
    licence: 'NLOD',
    attribution: 'Regobs / NVE',
  },
  {
    id: 'slf',
    name: 'SLF avalanche bulletin',
    provider: 'WSL Institute for Snow and Avalanche Research SLF',
    ports: ['avalanche'],
    footprint: { boxes: [SWITZERLAND], countries: ['ch'] },
    access: 'open',
    licence: 'free, with attribution',
    attribution: 'SLF',
    note: 'CAAML v6; region shapes from EAWS (CC0).',
  },
  {
    id: 'eaws-at',
    name: 'Austrian avalanche bulletins',
    provider: 'The avalanche warning services of the Austrian states and the Euregio, via avalanche.report',
    ports: ['avalanche'],
    footprint: { boxes: [AUSTRIA, EUREGIO_SOUTH], countries: ['at'] },
    access: 'open',
    licence: 'free, with attribution',
    attribution:
      'Lawinenwarndienste Kärnten, Niederösterreich, Oberösterreich, Salzburg, Steiermark, Tirol, Vorarlberg; Euregio',
    note: 'CAAML v6, one file per service and day (EAWS); with Tirol, South Tyrol and Trentino. Region shapes from EAWS (CC0).',
  },
  // Station networks: all networks at a place are used together, not only the first.
  {
    id: 'frost',
    name: 'Frost',
    provider: 'MET Norway',
    ports: ['stations'],
    footprint: { boxes: [NORWAY, SVALBARD], countries: ['no'] },
    access: 'key',
    licence: 'CC BY 4.0',
    attribution: 'MET Norway',
    note: 'Free client id, registered with an e-mail.',
  },
  {
    id: 'nve',
    name: 'NVE HydAPI',
    provider: 'NVE',
    ports: ['stations'],
    footprint: { boxes: [NORWAY], countries: ['no'] },
    access: 'key',
    licence: 'NLOD',
    attribution: 'NVE',
    note: 'Free key, by e-mail.',
  },
  {
    id: 'vegvesen',
    name: 'Road weather (DATEX)',
    provider: 'Statens vegvesen',
    ports: ['stations'],
    footprint: { boxes: [NORWAY], countries: ['no'] },
    access: 'signup',
    licence: 'NLOD',
    attribution: 'Statens vegvesen',
    note: 'Free DATEX user, by request.',
  },
  {
    id: 'smhi',
    name: 'SMHI',
    provider: 'SMHI',
    ports: ['stations'],
    footprint: { boxes: [SWEDEN], countries: ['se'] },
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'SMHI',
    note: 'Latest hour of all stations per call; snow depth daily.',
  },
  {
    id: 'meteoswiss',
    name: 'SwissMetNet',
    provider: 'MeteoSwiss',
    ports: ['stations'],
    footprint: { boxes: [SWITZERLAND], countries: ['ch'] },
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'MeteoSwiss',
    note: 'One file per station: the last day, hourly.',
  },
  {
    id: 'imis',
    name: 'IMIS',
    provider: 'SLF',
    ports: ['stations'],
    footprint: { boxes: [SWITZERLAND], countries: ['ch'] },
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'SLF',
    note: 'About 200 stations high in the Alps: snow, ridge wind. The last day, half-hourly.',
  },
  {
    id: 'tawes',
    name: 'TAWES',
    provider: 'GeoSphere Austria',
    ports: ['stations'],
    footprint: { boxes: [AUSTRIA], countries: ['at'] },
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'GeoSphere Austria',
    note: 'About 285 stations, every 10 minutes; snow depth at about 115.',
  },
  {
    id: 'lwd-tirol',
    name: 'LWD Tirol stations',
    provider: 'Land Tirol (avalanche warning service, hydrology office)',
    ports: ['stations'],
    footprint: { boxes: [TIROL], countries: ['at'] },
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: 'Land Tirol',
    note: 'About 220 stations, many on ridges and summits: the latest hour only.',
  },
  // Ready-made routes (docs/PLAN-routes.md): live, asked by the Worker.
  {
    id: 'swiss-snow-routes',
    name: 'Ski and snowshoe routes',
    provider: 'swisstopo and the Swiss Alpine Club SAC',
    ports: ['routes'],
    activities: ['ski-tour', 'snowshoe'],
    // Also just over the border, in the neighbouring countries.
    footprint: { boxes: [{ south: 45.3, west: 5.2, north: 48.3, east: 11.3 }] },
    access: 'open',
    licence: 'swisstopo OGD',
    attribution: '© swisstopo, SAC',
    note: 'Updated once a year. Fair use; the Worker sends a User-Agent with a contact.',
  },
  {
    id: 'swiss-hiking',
    name: 'Hiking routes',
    provider: 'SwitzerlandMobility and the Federal Roads Office FEDRO',
    ports: ['routes'],
    activities: ['hike'],
    footprint: { boxes: [SWITZERLAND], countries: ['ch'] },
    access: 'open',
    licence: 'opendata.swiss, free use',
    attribution: '© FEDRO, SwitzerlandMobility',
  },
  {
    id: 'swiss-cycling',
    name: 'Cycle routes',
    provider: 'SwitzerlandMobility and the Federal Roads Office FEDRO',
    ports: ['routes'],
    activities: ['bike'],
    footprint: { boxes: [SWITZERLAND], countries: ['ch'] },
    access: 'open',
    licence: 'opendata.swiss, free use',
    attribution: '© FEDRO, SwitzerlandMobility',
  },
  {
    id: 'swiss-mountainbiking',
    name: 'Mountain bike routes',
    provider: 'SwitzerlandMobility and the Federal Roads Office FEDRO',
    ports: ['routes'],
    activities: ['mtb'],
    footprint: { boxes: [SWITZERLAND], countries: ['ch'] },
    access: 'open',
    licence: 'opendata.swiss, free use',
    attribution: '© FEDRO, SwitzerlandMobility',
  },
  {
    id: 'southtyrol-hiking',
    name: 'Hiking trails',
    provider: 'Provincia autonoma di Bolzano – Alto Adige',
    ports: ['routes'],
    activities: ['hike'],
    footprint: { boxes: [SOUTH_TYROL], countries: ['it'] },
    part: 'South Tyrol',
    access: 'open',
    licence: 'CC0',
    attribution: 'Autonome Provinz Bozen – Südtirol',
  },
  {
    id: 'southtyrol-mountainbiking',
    name: 'Mountain bike routes',
    provider: 'Provincia autonoma di Bolzano – Alto Adige',
    ports: ['routes'],
    activities: ['mtb'],
    footprint: { boxes: [SOUTH_TYROL], countries: ['it'] },
    part: 'South Tyrol',
    access: 'open',
    licence: 'CC0',
    attribution: 'Autonome Provinz Bozen – Südtirol',
  },
  {
    id: 'tirol-cycling',
    name: 'Cycle and mountain bike routes',
    provider: 'Land Tirol',
    ports: ['routes'],
    activities: ['mtb', 'bike'],
    footprint: { boxes: [TIROL], countries: ['at'] },
    part: 'Tirol',
    access: 'open',
    licence: 'CC0',
    attribution: 'Land Tirol, Autonome Provinz Bozen – Südtirol',
  },
  {
    id: 'norway-cycling',
    name: 'Cycle routes',
    provider: 'Kartverket, from the road authority and municipalities',
    ports: ['routes'],
    activities: ['bike', 'mtb'],
    footprint: { boxes: [NORWAY], countries: ['no'] },
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: '© Kartverket',
  },
  {
    id: 'norway-ski-tracks',
    name: 'Ski tracks',
    provider: 'Kartverket, from DNT, municipalities and ski clubs',
    ports: ['routes'],
    activities: ['ski-track'],
    footprint: { boxes: [NORWAY], countries: ['no'] },
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: '© Kartverket',
  },
  {
    id: 'norway-foot-trails',
    name: 'Foot trails',
    provider: 'Kartverket, from DNT and municipalities',
    ports: ['routes'],
    activities: ['hike'],
    footprint: { boxes: [NORWAY], countries: ['no'] },
    access: 'open',
    licence: 'CC BY 4.0',
    attribution: '© Kartverket',
    note: 'Slow round the cities: up to 26 seconds for a map square.',
  },
  // Places to keep out of (docs/PLAN-sharing.md): live, asked by the Worker when somebody shares a route.
  {
    id: 'norway-closed',
    name: 'Protected areas closed to people',
    provider: 'Miljødirektoratet',
    ports: ['closed'],
    footprint: { boxes: [NORWAY, SVALBARD], countries: ['no'] },
    access: 'open',
    licence: 'NLOD 2.0',
    attribution: 'Miljødirektoratet',
    note: 'Bans in protected areas only, not those a municipality makes for wildlife or avalanches.',
  },
  {
    id: 'swiss-closed',
    name: 'Wildlife zones and game reserves',
    provider: 'Federal Office for the Environment FOEN and the cantons',
    ports: ['closed'],
    footprint: { boxes: [SWITZERLAND], countries: ['ch'] },
    access: 'open',
    licence: 'geo.admin.ch, free with attribution',
    attribution: '© FOEN, cantons',
    note: 'Updated at the start of winter. Not every canton has reported all its zones.',
  },
  // Radar.
  {
    id: 'rainviewer',
    name: 'RainViewer',
    provider: 'RainViewer',
    ports: ['radar'],
    footprint: 'world',
    access: 'open',
    licence: 'free, with attribution',
    attribution: 'RainViewer',
  },
];

const BY_ID = new Map(SOURCES.map((s) => [s.id, s]));
export const sourceInfo = (id: string): SourceInfo | undefined => BY_ID.get(id);

const inBox = (p: LatLon, b: BBox) => p.lat >= b.south && p.lat <= b.north && p.lon >= b.west && p.lon <= b.east;

/** Does the source have data at this place (its footprint)? `country`: the place's, when already known. */
export function covers(s: SourceInfo, p: LatLon, country: string | undefined = countryAt(p)): boolean {
  const f = s.footprint;
  if (f === 'world') return true;
  if (f.boxes && !f.boxes.some((b) => inBox(p, b))) return false;
  return !f.countries || (!!country && f.countries.includes(country));
}

/**
 * Each port's sources in one order, for everywhere (docs/PLAN-footprints.md): a place takes the first whose footprint
 * covers it and that is available. Finest weather first; footprints that don't overlap (avalanche services, station
 * networks, snow models) in any order. Stations are all used together, not only the first.
 */
export const ORDER: Record<Port, string[]> = {
  weather: ['met-nordic', 'icon-ch', 'ecmwf', 'icon', 'gfs'],
  aloft: ['ecmwf', 'icon', 'gfs'],
  dailyWeather: ['met-nordic-daily'],
  snowpack: ['senorge', 'snowgrid'],
  uv: ['uv-daily'],
  avalanche: ['varsom', 'slf', 'eaws-at'],
  observations: ['regobs'],
  stations: ['frost', 'nve', 'vegvesen', 'smhi', 'meteoswiss', 'imis', 'tawes', 'lwd-tirol'],
  radar: ['rainviewer'],
  // South Tyrol's before Italy's: of a place in both, the one with all its names and its height is kept.
  places: ['kartverket-names', 'geoadmin-names', 'tirol-names', 'southtyrol-names', 'igmi-names', 'ign-names'],
  routes: [
    'swiss-snow-routes',
    'swiss-hiking',
    'swiss-cycling',
    'swiss-mountainbiking',
    'southtyrol-hiking',
    'southtyrol-mountainbiking',
    'tirol-cycling',
    'norway-ski-tracks',
    'norway-foot-trails',
    'norway-cycling',
  ],
  closed: ['norway-closed', 'swiss-closed'],
};

/**
 * Where the builder makes things ahead, because people go there (docs/PLAN-footprints.md): its countries, whole, and
 * a shape of its own (the Alps we drew, over several countries). Weather is built over all of it, each model within
 * its footprint; daily products, station networks and avalanche services over the countries their footprints take
 * in. An area may put a port in another order: the global models fit one part of the world better than another
 * (ECMWF over the Nordic countries, ICON over the Alps).
 */
export type BuildArea = {
  id: string;
  name: string;
  /** Its countries (shapes.ts), whole, each with the box the builder builds in (Norway's: the mainland). */
  countries: BuiltCountry[];
  /** A shape of its own (shapes.ts), over the countries' borders: the Alps. */
  shape?: string;
  prefer?: Partial<Record<Port, string[]>>;
};

export const BUILD_AREAS: BuildArea[] = [
  {
    id: 'nordic',
    name: 'The Nordic mountains',
    countries: [
      { id: 'no', bbox: NORWAY },
      { id: 'se', bbox: SWEDEN },
    ],
    prefer: {
      weather: ['met-nordic', 'ecmwf', 'icon', 'gfs'],
      aloft: ['ecmwf', 'icon', 'gfs'],
    },
  },
  {
    id: 'alps',
    name: 'The Alps',
    countries: [
      { id: 'ch', bbox: SWITZERLAND },
      { id: 'at', bbox: AUSTRIA },
    ],
    // From the Ligurian coast to Ljubljana and the Bavarian Alps (drawn.ts): France's, Italy's, Germany's and
    // Slovenia's Alps.
    shape: 'alps',
    prefer: {
      weather: ['icon-ch', 'icon', 'ecmwf', 'gfs'],
      aloft: ['icon', 'ecmwf', 'gfs'],
    },
  },
];

/** Is a place in a build area: in one of its countries, or in its shape? `country`: the place's, when known. */
export const inBuildArea = (a: BuildArea, p: LatLon, country: string | undefined = countryAt(p)): boolean =>
  (!!country && a.countries.some((c) => c.id === country)) || (!!a.shape && inShape(shape(a.shape), p));

/** The build area a place is in, if any. `country`: the place's, when already known. */
export function buildAreaAt(p: LatLon, country: string | undefined = countryAt(p)): BuildArea | undefined {
  return BUILD_AREAS.find((a) => inBuildArea(a, p, country));
}

/** The boxes the builder fetches an area's weather over: its countries' and its shape's. */
export const buildBoxes = (a: BuildArea): BBox[] => [
  ...a.countries.map((c) => c.bbox),
  ...(a.shape ? [shapeBox(shape(a.shape))] : []),
];

/** The build areas, by id. Builder settings from before build areas name countries: each stands for its area. */
export function buildAreas(ids: string[]): BuildArea[] {
  const want = new Set(ids.map((id) => buildAreaAtCountry(id)?.id ?? id));
  return BUILD_AREAS.filter((a) => want.has(a.id));
}
const buildAreaAtCountry = (country: string) => BUILD_AREAS.find((a) => a.countries.some((c) => c.id === country));

/** A country of a build area, with the box the builder builds in. */
export type BuiltCountry = { id: string; bbox: BBox };

/**
 * The countries, of these, where a source has data, by its footprint: all of them for one that covers the world,
 * else those its countries name, or whose box meets its boxes. Where the builder builds a daily product, reads a
 * station network or an avalanche service (seNorge in Norway, Tirol's stations in Austria).
 */
export function countriesFor<C extends BuiltCountry>(s: SourceInfo, all: C[]): C[] {
  const f = s.footprint;
  if (f === 'world') return all;
  return all.filter(
    (c) =>
      (!f.countries || f.countries.includes(c.id)) &&
      (!f.boxes ||
        f.boxes.some(
          (b) => b.south <= c.bbox.north && b.north >= c.bbox.south && b.west <= c.bbox.east && b.east >= c.bbox.west,
        )),
  );
}

/** A port's sources with data in a country, in the global order (the builder's core file: Varsom in Norway). */
export const sourcesIn = (port: Port, c: BuiltCountry): SourceInfo[] =>
  ORDER[port].map((id) => BY_ID.get(id)).filter((s): s is SourceInfo => !!s && countriesFor(s, [c]).length > 0);

/**
 * The weather models a build area builds: its own order where it has one, else the global one, finest first; those
 * whose footprint reaches one of its countries.
 */
export const areaModels = (a: BuildArea): string[] =>
  (a.prefer?.weather ?? ORDER.weather).filter((id) => {
    const s = BY_ID.get(id);
    return !!s && countriesFor(s, a.countries).length > 0;
  });

/**
 * A port's sources at a place, best first: its build area's order where it has one for the port, then the global
 * order; those whose footprint covers the place and that are available (a key set, a model that is built). Without
 * a place: the first build area's order, then the global one, none left out for where they are.
 */
export function ranked(port: Port, at?: LatLon, available: (id: string) => boolean = () => true): SourceInfo[] {
  const country = at && countryAt(at); // once: it is the slow part
  const area = at ? buildAreaAt(at, country) : BUILD_AREAS[0];
  const ids = [...(area?.prefer?.[port] ?? []), ...ORDER[port]];
  const out: SourceInfo[] = [];
  for (const id of new Set(ids)) {
    const s = BY_ID.get(id);
    if (s && s.ports.includes(port) && (!at || covers(s, at, country)) && available(id)) out.push(s);
  }
  return out;
}

/** The source to use for a port at a place: the best one there that is available. */
export const pick = (port: Port, at?: LatLon, available?: (id: string) => boolean): SourceInfo | undefined =>
  ranked(port, at, available)[0];

/** Every source some build area or the global order has for a port, build areas' first: what the services fetch or build. */
export function sourcesFor(port: Port): SourceInfo[] {
  const ids = [...BUILD_AREAS.flatMap((a) => a.prefer?.[port] ?? []), ...ORDER[port]];
  return [...new Set(ids)].map((id) => BY_ID.get(id)).filter((s): s is SourceInfo => !!s && s.ports.includes(port));
}

/**
 * A country's place-name sources (docs/PLAN-search.md), in the global order: those whose footprint names the country.
 * The Worker asks them for `/api/search/<country>/<text>`.
 */
export const placeSources = (country: string): string[] =>
  ORDER.places.filter((id) => {
    const f = BY_ID.get(id)?.footprint;
    return !!f && f !== 'world' && !!f.countries?.includes(country);
  });

/** A port's sources that may have something in a box, in the global order. */
export const sourcesInBox = (port: Port, b: BBox): SourceInfo[] =>
  sourcesFor(port).filter((s) => {
    const boxes = s.footprint === 'world' ? undefined : s.footprint.boxes;
    return (
      !boxes || boxes.some((c) => c.south <= b.north && c.north >= b.south && c.west <= b.east && c.east >= b.west)
    );
  });

/** The route sources with something in a box, for any of these activities. */
export const routeSourcesIn = (b: BBox, activities: readonly Activity[]): SourceInfo[] =>
  sourcesInBox('routes', b).filter((s) => s.activities?.some((a) => activities.includes(a)));

/** The activities some source has routes for, in one order: the map's switches. */
export const routeActivities = (): Activity[] => [...new Set(sourcesFor('routes').flatMap((s) => s.activities ?? []))];

/** The countries with place names to search, in the order of their sources. */
export const placeCountries = (): string[] => [
  ...new Set(
    ORDER.places.flatMap((id) => {
      const f = BY_ID.get(id)?.footprint;
      return f && f !== 'world' ? (f.countries ?? []) : [];
    }),
  ),
];

/** The parts of a country its place names cover, when no source has all of it (Austria: Tirol). */
export function placeParts(country: string): string[] {
  const parts = placeSources(country).map((id) => BY_ID.get(id)?.part);
  return parts.every((p) => p !== undefined) ? parts : [];
}
