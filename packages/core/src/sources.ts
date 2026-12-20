// The source registry (docs/PLAN-regions.md): what each data source is (the catalog), which ones each region prefers
// for each port, in order (the profiles), and pick(), which says what to use at a place. Data only: the adapters
// implement the sources, and the services and the app create or choose them from here instead of by hand.
//
// Base maps keep their own list with coverage (basemaps.ts); this registry is for the data on top of them.
import type { BBox, LatLon } from './domain';
import { pointInRing } from './grid';
import { OUTLINES } from './outlines';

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

/** Where a source has data: everywhere, or inside these boxes (outlines can come later). */
export type Coverage = 'world' | BBox[];

/** How to get access: open (no key, no sign-up), a key (free, from an account), or by joining a list. */
export type Access = 'open' | 'key' | 'signup';

export type SourceInfo = {
  /** The id used everywhere: a model's id, a daily product's id, or the adapter's id. */
  id: string;
  name: string;
  provider: string;
  ports: Port[];
  coverage: Coverage;
  /** Grid spacing in km, for gridded sources: says how fine its weather tiles may go. */
  resolutionKm?: number;
  /** Forecast length in hours, where it has one. */
  horizonH?: number;
  access: Access;
  licence: string;
  attribution: string;
  note?: string;
};

export type Region = {
  id: string;
  name: string;
  /** The box the services build ahead (for Norway the mainland). */
  bbox: BBox;
  /**
   * The country's outline (Natural Earth, outlines.ts): the one border for everything. It decides which region a place
   * is in (with NEAR_KM around it) and where the conditions service fetches weather.
   */
  outline?: [number, number][][];
  /** Per port, the sources in order of preference: the first one that covers the place and is available wins. */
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
    coverage: [NORDIC],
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
    coverage: [ALPS],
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
    coverage: 'world',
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
    coverage: 'world',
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
    coverage: 'world',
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
    coverage: [NORDIC],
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
    coverage: [NORWAY],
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
    coverage: 'world',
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
    coverage: [AUSTRIA],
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
    coverage: [NORWAY, SVALBARD],
    access: 'open',
    licence: 'NLOD',
    attribution: 'NVE / Varsom',
  },
  {
    id: 'regobs',
    name: 'Regobs',
    provider: 'NVE',
    ports: ['observations'],
    coverage: [NORWAY, SVALBARD, SWEDEN],
    access: 'open',
    licence: 'NLOD',
    attribution: 'Regobs / NVE',
  },
  {
    id: 'slf',
    name: 'SLF avalanche bulletin',
    provider: 'WSL Institute for Snow and Avalanche Research SLF',
    ports: ['avalanche'],
    coverage: [SWITZERLAND],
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
    coverage: [AUSTRIA, EUREGIO_SOUTH],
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
    coverage: [NORWAY, SVALBARD],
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
    coverage: [NORWAY],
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
    coverage: [NORWAY],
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
    coverage: [SWEDEN],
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
    coverage: [SWITZERLAND],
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
    coverage: [SWITZERLAND],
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
    coverage: [AUSTRIA],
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
    coverage: [TIROL],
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
    coverage: 'world',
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
    outline: OUTLINES.no,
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
    outline: OUTLINES.se,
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
    outline: OUTLINES.ch,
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
    outline: OUTLINES.at,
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

/** Does the source have data at this place? */
export const covers = (s: SourceInfo, p: LatLon) => s.coverage === 'world' || s.coverage.some((b) => inBox(p, b));

/** Each ring with its box, so most rings are passed over without the full test. */
const ringsOf = new Map<Region, { box: BBox; ring: [number, number][] }[]>();
const ringBox = (ring: [number, number][]): BBox => ({
  south: Math.min(...ring.map((q) => q[1])),
  north: Math.max(...ring.map((q) => q[1])),
  west: Math.min(...ring.map((q) => q[0])),
  east: Math.max(...ring.map((q) => q[0])),
});
/** Is the place in the region: inside its outline, or its box where it has none. */
export function inRegion(r: Region, p: LatLon): boolean {
  if (!r.outline) return inBox(p, r.bbox);
  let rings = ringsOf.get(r);
  if (!rings) ringsOf.set(r, (rings = r.outline.map((ring) => ({ box: ringBox(ring), ring }))));
  return rings.some(({ box, ring }) => inBox(p, box) && pointInRing(p.lon, p.lat, ring));
}

/**
 * Is the box, grown by `marginKm` on every side, wholly inside the region's outline (its box where it has none)? Its
 * centre is inside and no edge of the outline touches the grown box. For skipping map tiles another map fills: the
 * margin covers the outline's coarseness (about 1.5 km).
 */
export function boxInRegion(r: Region, b: BBox, marginKm: number): boolean {
  const mid = (b.south + b.north) / 2;
  const dLat = marginKm / 110.57,
    dLon = marginKm / Math.max(111.32 * Math.cos((mid * Math.PI) / 180), 1);
  const g: BBox = { south: b.south - dLat, north: b.north + dLat, west: b.west - dLon, east: b.east + dLon };
  if (!r.outline)
    return g.south >= r.bbox.south && g.north <= r.bbox.north && g.west >= r.bbox.west && g.east <= r.bbox.east;
  if (!inRegion(r, { lat: mid, lon: (b.west + b.east) / 2 })) return false; // also builds the rings' boxes
  for (const { box, ring } of ringsOf.get(r) ?? []) {
    if (box.north < g.south || box.south > g.north || box.east < g.west || box.west > g.east) continue;
    for (let i = 0; i + 1 < ring.length; i++) if (segmentMeetsBox(ring[i], ring[i + 1], g)) return false;
  }
  return true;
}

/**
 * Where a box (a map tile) lies against the region's outline grown by `growKm` (shrunk, when negative): wholly inside
 * the grown outline, wholly outside it, or across its edge. For drawing a national map only inside its country
 * (MapView's mask): inside, the tile is drawn as it is; outside, not fetched; across, clipped.
 */
export function boxAgainstRegion(r: Region, b: BBox, growKm: number): 'inside' | 'outside' | 'edge' {
  if (!r.outline) return 'inside'; // no outline, no mask
  if (boxInRegion(r, b, Math.max(0, -growKm))) return 'inside';
  growKm = Math.max(0, growKm); // shrunk: outside the outline is outside
  const mid = (b.south + b.north) / 2;
  const dLat = growKm / 110.57,
    dLon = growKm / Math.max(111.32 * Math.cos((mid * Math.PI) / 180), 1);
  const g: BBox = { south: b.south - dLat, north: b.north + dLat, west: b.west - dLon, east: b.east + dLon };
  for (const { box, ring } of ringsOf.get(r) ?? []) {
    // built by boxInRegion
    if (box.north < g.south || box.south > g.north || box.east < g.west || box.west > g.east) continue;
    for (let i = 0; i + 1 < ring.length; i++) if (segmentMeetsBox(ring[i], ring[i + 1], g)) return 'edge';
  }
  // No edge near: the box is wholly inside or wholly outside, as its centre.
  return inRegion(r, { lat: mid, lon: (b.west + b.east) / 2 }) ? 'inside' : 'outside';
}

/** Does the segment a–b ([lon, lat]) touch the box? Liang–Barsky clipping. */
function segmentMeetsBox(a: [number, number], b: [number, number], g: BBox): boolean {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  let t0 = 0,
    t1 = 1;
  for (const [p, q] of [
    [-dx, a[0] - g.west],
    [dx, g.east - a[0]],
    [-dy, a[1] - g.south],
    [dy, g.north - a[1]],
  ]) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return true;
}

/** How far outside an outline a place still belongs to the region: the coast at 1:10 m misses towns and skerries. */
export const NEAR_KM = 10;

/** Distance in km from a place to a region's outline (an equirectangular approximation: fine at these distances). */
function kmToOutline(r: Region, p: LatLon, within: number): number {
  const kx = 111.32 * Math.cos((p.lat * Math.PI) / 180),
    ky = 110.57;
  const dLat = within / ky,
    dLon = within / Math.max(kx, 1);
  let best = Infinity;
  inRegion(r, p); // builds the rings' boxes
  for (const { box, ring } of ringsOf.get(r) ?? []) {
    if (p.lat < box.south - dLat || p.lat > box.north + dLat || p.lon < box.west - dLon || p.lon > box.east + dLon)
      continue;
    for (let i = 0; i + 1 < ring.length; i++) {
      const ax = (ring[i][0] - p.lon) * kx,
        ay = (ring[i][1] - p.lat) * ky;
      const bx = (ring[i + 1][0] - p.lon) * kx,
        by = (ring[i + 1][1] - p.lat) * ky;
      const dx = bx - ax,
        dy = by - ay,
        l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return best;
}

/**
 * Is the place inside the region's outline, or within `growKm` of it? Negative: inside, and at least that far from
 * the outline. The test for a map's `area` (basemaps.ts).
 */
export function inRegionGrown(r: Region, p: LatLon, growKm: number): boolean {
  if (!r.outline || growKm === 0) return inRegion(r, p);
  if (growKm < 0) return inRegion(r, p) && kmToOutline(r, p, -growKm) > -growKm;
  return inRegion(r, p) || kmToOutline(r, p, growKm) <= growKm;
}

/**
 * The region a place is in: the one whose outline it is inside, else the one whose outline is nearest within NEAR_KM
 * (a coastal town, a skerry, the fjord); the world region outside all of them.
 */
export function regionAt(p: LatLon): Region {
  const inside = REGIONS.find((r) => inRegion(r, p));
  if (inside) return inside;
  let best: Region | undefined,
    bestKm = NEAR_KM;
  for (const r of REGIONS) {
    if (!r.outline) continue;
    const km = kmToOutline(r, p, NEAR_KM);
    if (km <= bestKm) {
      best = r;
      bestKm = km;
    }
  }
  return best ?? WORLD_REGION;
}

/**
 * The sources for a port at a place, best first: the region's list, then the world's, keeping those that cover the
 * place and are available (a key set, a model that is built). Without a place: the first region's order.
 */
export function ranked(port: Port, at?: LatLon, available: (id: string) => boolean = () => true): SourceInfo[] {
  const region = at ? regionAt(at) : REGIONS[0];
  const ids = [...(region.prefer[port] ?? []), ...(WORLD_REGION.prefer[port] ?? [])];
  const out: SourceInfo[] = [];
  for (const id of new Set(ids)) {
    const s = BY_ID.get(id);
    if (s && s.ports.includes(port) && (!at || covers(s, at)) && available(id)) out.push(s);
  }
  return out;
}

/** The source to use for a port at a place: the best one there that is available. */
export const pick = (port: Port, at?: LatLon, available?: (id: string) => boolean): SourceInfo | undefined =>
  ranked(port, at, available)[0];

export const regionById = (id: string): Region | undefined => REGIONS.find((r) => r.id === id);

/** Every source some region uses for a port, in order of preference: what the services fetch or build. */
export function sourcesFor(port: Port): SourceInfo[] {
  const ids = [...REGIONS, WORLD_REGION].flatMap((r) => r.prefer[port] ?? []);
  return [...new Set(ids)].map((id) => BY_ID.get(id)).filter((s): s is SourceInfo => !!s && s.ports.includes(port));
}
