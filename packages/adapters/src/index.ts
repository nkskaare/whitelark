export { VarsomAdapter } from './norway/varsom';
export { RegobsAdapter } from './norway/regobs';
export { OpenMeteoAdapter, OpenMeteoDailyAdapter, windProfile } from './global/openmeteo';
export { SeNorgeAdapter } from './norway/senorge';
export { RainViewerAdapter } from './global/rainviewer';
export { HttpError, LiveSourceError, PlaceSearchError, RateLimited, USER_AGENT } from './common/http';
export { onNotice } from './common/notice';
export { FrostAdapter } from './norway/frost';
export { HydApiAdapter } from './norway/hydapi';
export { VegvesenAdapter } from './norway/vegvesen';
export { SmhiAdapter } from './sweden/smhi';
export { SlfAdapter } from './switzerland/slf';
export { EawsAdapter } from './europe/eaws';
export { TawesAdapter } from './austria/tawes';
export { LwdTirolAdapter } from './austria/lwdtirol';
export { SnowgridAdapter } from './austria/snowgrid';
export { MeteoSwissAdapter } from './switzerland/meteoswiss';
export { ImisAdapter } from './switzerland/imis';
export { KartverketPlaces, placesFromKartverket } from './norway/kartverket';
export { GeoAdminPlaces, placesFromGeoAdmin } from './switzerland/geoadmin';
export { NorwayTrails, piecesFromGml, routesFromPieces } from './norway/trails';
export { SwitzerlandMobility } from './switzerland/mobility';
export { BolzanoRoutes } from './italy/bolzanoroutes';
export { SwissSnowRoutes, routeFromSwiss } from './switzerland/snowroutes';
export { SwissWildlife, closedFromSwiss } from './switzerland/wildlife';
export { NorwayRestrictions, closedFromNorway } from './norway/restrictions';
export { TirolPlaces, placesFromTirol } from './austria/tirol';
export { IgnPlaces, placesFromIgn } from './france/ign';
export { IgmiPlaces, placesFromIgmi } from './italy/igmi';
export { SouthTyrolPlaces, placesFromSouthTyrol } from './italy/southtyrol';
export {
  avalancheSources,
  observationSources,
  stationSources,
  dailySources,
  placeSearches,
  routeSources,
  closedSources,
  type SourceKeys,
} from './registry';
