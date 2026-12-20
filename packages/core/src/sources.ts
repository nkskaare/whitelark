// The source registry (docs/PLAN-regions.md): what each data source is (the catalog), which ones each region prefers
// for each port, in order (the profiles), and pick(), which says what to use at a place. Data only: the adapters
// implement the sources, and the services and the app create or choose them from here instead of by hand.
//
// Base maps keep their own list with coverage (basemaps.ts); this registry is for the data on top of them.
import type { BBox, LatLon } from './domain';
import { countryAt } from './shapes';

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
  | 'places'; //       place-name search (PlaceSearch, places.ts), live, through the Worker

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
  /** Grid spacing in km, for gridded sources: says how fine its weather tiles may go. */
  resolutionKm?: number;
  /** Forecast length in hours, where it has one. */
  horizonH?: number;
  access: Access;
  licence: string;
  attribution: string;
  note?: string;
};

/**
 * A country as the builder still sees it, until it builds over build areas (docs/PLAN-footprints.md, step 2): its box
 * and the sources it builds. Which source a place gets no longer reads these lists: see `ranked`.
 */
export type Region = {
  id: string;
  name: string;
  /** The box the services build ahead (for Norway the mainland). */
  bbox: BBox;
  /** Per port, the sources the builder builds and fetches for it. */
  prefer: Partial<Record<Port, string[]>>;
};

// Boxes. Norway's is the same as the tiles' and the base maps'.
const NORWAY: BBox = { south: 57.9, west: 4.5, north: 71.3, east: 31.3 };
const SVALBARD: BBox = { south: 74.0, west: 10.0, north: 81.0, east: 34.0 };
const SWEDEN: BBox = { south: 55.3, west: 10.9, north: 69.1, east: 24.2 };
const SWITZERLAND: BBox = { south: 45.8, west: 5.9, north: 47.9, east: 10.6 };
const AUSTRIA: BBox = { south: 46.3, west: 9.5, north: 49.1, east: 17.2 };
/** Tirol (North and East Tyrol), for its avalanche service's stations. */
const TIROL: BBox = { south: 46.6, west: 10.0, north: 47.8, east: 13.0 };
/** The Euregio's Italian side, South Tyrol and Trentino: Tirol's avalanche bulletin covers them too. */
const EUREGIO_SOUTH: BBox = { south: 45.6, west: 10.3, north: 47.1, east: 12.5 };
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
    coverage: [NORWAY, SVALBARD],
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
    coverage: [SWITZERLAND],
    access: 'open',
    licence: 'swisstopo OGD',
    attribution: '© swisstopo',
    note: 'Fair use; the Worker sends a User-Agent with a contact.',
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
  // Station networks: all of a region's networks are used together, not only the first.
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

/**
 * Everywhere without a region of its own: the finest model that covers the place, then the global ones (MET Nordic
 * over the rest of the Nordic countries, ECMWF beyond). Always last when looking for a source.
 */
export const WORLD_REGION: Region = {
  id: 'world',
  name: 'Elsewhere',
  bbox: { south: -90, west: -180, north: 90, east: 180 },
  prefer: {
    weather: ['met-nordic', 'icon-ch', 'ecmwf', 'icon', 'gfs'],
    aloft: ['ecmwf', 'icon', 'gfs'],
    uv: ['uv-daily'],
    radar: ['rainviewer'],
  },
};

export const REGIONS: Region[] = [
  {
    id: 'no',
    name: 'Norway',
    bbox: NORWAY,
    prefer: {
      weather: ['met-nordic', 'ecmwf', 'icon', 'gfs'],
      aloft: ['ecmwf', 'icon', 'gfs'],
      dailyWeather: ['met-nordic-daily'],
      snowpack: ['senorge'],
      avalanche: ['varsom'],
      observations: ['regobs'],
      stations: ['frost', 'nve', 'vegvesen'],
      places: ['kartverket-names'],
      uv: ['uv-daily'],
      radar: ['rainviewer'],
    },
  },
  {
    // Open sources first (docs/PLAN-regions.md): no avalanche forecasts yet (no open feed from Naturvårdsverket).
    id: 'se',
    name: 'Sweden',
    bbox: SWEDEN,
    prefer: {
      weather: ['met-nordic', 'ecmwf', 'icon', 'gfs'],
      aloft: ['ecmwf', 'icon', 'gfs'],
      dailyWeather: ['met-nordic-daily'],
      observations: ['regobs'], // few: about two a month in Sweden (2026-12)
      stations: ['smhi'],
      uv: ['uv-daily'],
      radar: ['rainviewer'],
    },
  },
  {
    // Open sources (docs/PLAN-regions.md, step 4). No daily history or snow model yet.
    id: 'ch',
    name: 'Switzerland',
    bbox: SWITZERLAND,
    prefer: {
      weather: ['icon-ch', 'icon', 'ecmwf', 'gfs'],
      aloft: ['icon', 'ecmwf', 'gfs'],
      avalanche: ['slf'],
      stations: ['meteoswiss', 'imis'],
      places: ['geoadmin-names'],
      uv: ['uv-daily'],
      radar: ['rainviewer'],
    },
  },
  {
    // docs/PLAN-austria.md.
    id: 'at',
    name: 'Austria',
    bbox: AUSTRIA,
    prefer: {
      weather: ['icon-ch', 'icon', 'ecmwf', 'gfs'],
      aloft: ['icon', 'ecmwf', 'gfs'],
      avalanche: ['eaws-at'],
      snowpack: ['snowgrid'],
      stations: ['tawes', 'lwd-tirol'],
      uv: ['uv-daily'],
      radar: ['rainviewer'],
    },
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
};

/**
 * Where the builder makes things ahead, because people go there (docs/PLAN-footprints.md). For now the countries it
 * builds, in groups; drawn shapes come with the builder's step. An area may put a port in another order: the global
 * models fit one part of the world better than another (ECMWF over the Nordic countries, ICON over the Alps).
 */
export type BuildArea = {
  id: string;
  name: string;
  countries: string[];
  prefer?: Partial<Record<Port, string[]>>;
};

export const BUILD_AREAS: BuildArea[] = [
  {
    id: 'nordic',
    name: 'The Nordic mountains',
    countries: ['no', 'se'],
    prefer: { weather: ['met-nordic', 'ecmwf', 'icon', 'gfs'], aloft: ['ecmwf', 'icon', 'gfs'] },
  },
  {
    id: 'alps',
    name: 'The Alps',
    countries: ['ch', 'at'],
    prefer: { weather: ['icon-ch', 'icon', 'ecmwf', 'gfs'], aloft: ['icon', 'ecmwf', 'gfs'] },
  },
];

/** The build area a place is in, if any. `country`: the place's, when already known. */
export function buildAreaAt(p: LatLon, country: string | undefined = countryAt(p)): BuildArea | undefined {
  return country ? BUILD_AREAS.find((a) => a.countries.includes(country)) : undefined;
}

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

/** The builder's country for a place (until step 2): the country it belongs to, or the world. */
export const regionAt = (p: LatLon): Region => {
  const c = countryAt(p);
  return REGIONS.find((r) => r.id === c) ?? WORLD_REGION;
};

export const regionById = (id: string): Region | undefined => REGIONS.find((r) => r.id === id);

/** Every source some build area or the global order has for a port, build areas' first: what the services fetch or build. */
export function sourcesFor(port: Port): SourceInfo[] {
  const ids = [...BUILD_AREAS.flatMap((a) => a.prefer?.[port] ?? []), ...ORDER[port]];
  return [...new Set(ids)].map((id) => BY_ID.get(id)).filter((s): s is SourceInfo => !!s && s.ports.includes(port));
}
