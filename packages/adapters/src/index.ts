export { VarsomAdapter } from './norway/varsom';
export { RegobsAdapter } from './norway/regobs';
export { OpenMeteoAdapter, OpenMeteoDailyAdapter, windProfile } from './global/openmeteo';
export { SeNorgeAdapter } from './norway/senorge';
export { RainViewerAdapter } from './global/rainviewer';
export { HttpError, PlaceSearchError, RateLimited, USER_AGENT } from './common/http';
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
  type SourceKeys,
} from './registry';
