// Makes the adapter for a source in the catalog (packages/core/src/sources.ts). The services ask the registry which
// sources to use, then create them here, so adding a source is one catalog entry and one line below. Keys come from
// the caller (the server's environment); a source whose key is missing is skipped.
import {
  sourcesFor,
  type AvalancheForecastSource,
  type ClosedSource,
  type DailyConditionsSource,
  type ObservationSource,
  type PlaceSearch,
  type Port,
  type RouteSource,
  type StationSource,
  type TileableDailySource,
} from '@whitelark/core';
import { FrostAdapter } from './norway/frost';
import { HydApiAdapter } from './norway/hydapi';
import { OpenMeteoDailyAdapter, UV_DAILY } from './global/openmeteo';
import { RegobsAdapter } from './norway/regobs';
import { SeNorgeAdapter } from './norway/senorge';
import { SmhiAdapter } from './sweden/smhi';
import { SlfAdapter } from './switzerland/slf';
import { EawsAdapter } from './europe/eaws';
import { TawesAdapter } from './austria/tawes';
import { LwdTirolAdapter } from './austria/lwdtirol';
import { SnowgridAdapter } from './austria/snowgrid';
import { MeteoSwissAdapter } from './switzerland/meteoswiss';
import { ImisAdapter } from './switzerland/imis';
import { VarsomAdapter } from './norway/varsom';
import { VegvesenAdapter } from './norway/vegvesen';
import { KartverketPlaces } from './norway/kartverket';
import { GeoAdminPlaces } from './switzerland/geoadmin';
import { NorwayTrails } from './norway/trails';
import { SwitzerlandMobility } from './switzerland/mobility';
import { BolzanoRoutes } from './italy/bolzanoroutes';
import { SwissSnowRoutes } from './switzerland/snowroutes';
import { SwissWildlife } from './switzerland/wildlife';
import { NorwayRestrictions } from './norway/restrictions';
import { TirolPlaces } from './austria/tirol';
import { IgnPlaces } from './france/ign';
import { IgmiPlaces } from './italy/igmi';
import { SouthTyrolPlaces } from './italy/southtyrol';

/** The server's settings the adapters may need. Never in the app. */
export type SourceKeys = {
  openMeteoUrl?: string;
  frostClientId?: string;
  nveApiKey?: string;
  vegvesenUser?: string;
  vegvesenPassword?: string;
  /** Most observations to ask Regobs for at once. */
  regobsMax?: number;
  /** For the live place-name searches, route sources and closed areas: who asks, with a contact (geo.admin.ch wants one). */
  userAgent?: string;
};

const AVALANCHE: Record<string, (k: SourceKeys) => AvalancheForecastSource | undefined> = {
  varsom: () => new VarsomAdapter(),
  slf: () => new SlfAdapter(),
  'eaws-at': () => new EawsAdapter(),
};
const OBSERVATIONS: Record<string, (k: SourceKeys) => ObservationSource | undefined> = {
  regobs: (k) => new RegobsAdapter(k.regobsMax),
};
const STATIONS: Record<string, (k: SourceKeys) => StationSource | undefined> = {
  frost: (k) => (k.frostClientId ? new FrostAdapter(k.frostClientId) : undefined),
  nve: (k) => (k.nveApiKey ? new HydApiAdapter(k.nveApiKey) : undefined),
  vegvesen: (k) =>
    k.vegvesenUser && k.vegvesenPassword ? new VegvesenAdapter(k.vegvesenUser, k.vegvesenPassword) : undefined,
  smhi: () => new SmhiAdapter(),
  meteoswiss: () => new MeteoSwissAdapter(),
  imis: () => new ImisAdapter(),
  tawes: () => new TawesAdapter(),
  'lwd-tirol': () => new LwdTirolAdapter(),
};
const PLACES: Record<string, (k: SourceKeys) => PlaceSearch | undefined> = {
  'kartverket-names': (k) => new KartverketPlaces(k.userAgent),
  'geoadmin-names': (k) => new GeoAdminPlaces(k.userAgent),
  'tirol-names': (k) => new TirolPlaces(k.userAgent),
  'southtyrol-names': (k) => new SouthTyrolPlaces(k.userAgent),
  'igmi-names': (k) => new IgmiPlaces(k.userAgent),
  'ign-names': (k) => new IgnPlaces(k.userAgent),
};
const ROUTES: Record<string, (k: SourceKeys) => RouteSource | undefined> = {
  'swiss-snow-routes': (k) => new SwissSnowRoutes(k.userAgent),
  'swiss-hiking': (k) => new SwitzerlandMobility('hiking', k.userAgent),
  'swiss-cycling': (k) => new SwitzerlandMobility('cycling', k.userAgent),
  'swiss-mountainbiking': (k) => new SwitzerlandMobility('mountainbiking', k.userAgent),
  'southtyrol-hiking': (k) => new BolzanoRoutes('southtyrol-hiking', k.userAgent),
  'southtyrol-mountainbiking': (k) => new BolzanoRoutes('southtyrol-mountainbiking', k.userAgent),
  'tirol-cycling': (k) => new BolzanoRoutes('tirol-cycling', k.userAgent),
  'norway-cycling': (k) => new NorwayTrails('bike', k.userAgent),
  'norway-ski-tracks': (k) => new NorwayTrails('ski', k.userAgent),
  'norway-foot-trails': (k) => new NorwayTrails('foot', k.userAgent),
};
const CLOSED: Record<string, (k: SourceKeys) => ClosedSource | undefined> = {
  'norway-closed': (k) => new NorwayRestrictions(k.userAgent),
  'swiss-closed': (k) => new SwissWildlife(k.userAgent),
};
const DAILY: Record<string, (k: SourceKeys) => (DailyConditionsSource & TileableDailySource) | undefined> = {
  'met-nordic-daily': (k) => new OpenMeteoDailyAdapter(k.openMeteoUrl),
  'uv-daily': (k) => new OpenMeteoDailyAdapter(k.openMeteoUrl, UV_DAILY),
  senorge: () => new SeNorgeAdapter(),
  snowgrid: () => new SnowgridAdapter(),
};

/**
 * The sources for a port, made, in order of preference; those without their key left out. Default: every source the
 * build areas use (sourcesFor); or the ids given, such as one country's.
 */
function make<T>(
  port: Port,
  makers: Record<string, (k: SourceKeys) => T | undefined>,
  keys: SourceKeys,
  ids?: string[],
): T[] {
  return (ids ?? sourcesFor(port).map((s) => s.id)).flatMap((id) => {
    const m = makers[id];
    if (!m) throw new Error(`No adapter for source ${id} (${port})`);
    const a = m(keys);
    return a ? [a] : [];
  });
}

export const avalancheSources = (keys: SourceKeys = {}, ids?: string[]) => make('avalanche', AVALANCHE, keys, ids);
export const observationSources = (keys: SourceKeys = {}, ids?: string[]) =>
  make('observations', OBSERVATIONS, keys, ids);
export const stationSources = (keys: SourceKeys = {}, ids?: string[]) => make('stations', STATIONS, keys, ids);
export const placeSearches = (keys: SourceKeys = {}, ids?: string[]) => make('places', PLACES, keys, ids);
export const routeSources = (keys: SourceKeys = {}, ids?: string[]) => make('routes', ROUTES, keys, ids);
export const closedSources = (keys: SourceKeys = {}, ids?: string[]) => make('closed', CLOSED, keys, ids);

/** Daily history, snow models and the daily UV together, keyed by their product id. */
export const dailySources = (keys: SourceKeys = {}) => [
  ...make('dailyWeather', DAILY, keys),
  ...make('snowpack', DAILY, keys),
  ...make('uv', DAILY, keys),
];
