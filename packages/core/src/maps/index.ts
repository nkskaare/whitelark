// The base maps, one file each in a folder per country (README.md, "Adding a map"). The order is Auto's: the first is
// on top where two meet, for every kind (topo, grey, satellite). World maps last: the base of their kinds.
import { BasemapAt } from './austria/basemap-at';
import { Bev } from './austria/bev';
import { Ign } from './france/ign';
import { EsriImagery } from './global/esri';
import { OpenTopoMap } from './global/opentopomap';
import { Sentinel2 } from './global/sentinel2';
import { Igmi } from './italy/igmi';
import { Kartverket } from './norway/kartverket';
import { Swisstopo } from './switzerland/swisstopo';
import type { MapSourceClass, MapSource, MapKeys } from './types';

export const MAP_SOURCE_CLASSES: MapSourceClass[] = [
  Kartverket,
  Swisstopo, // above its neighbours: it draws them as fully as Switzerland
  Ign, // above IGMI: takes the slivers between France's and Italy's outlines
  Igmi,
  Bev,
  BasemapAt, // under BEV, where BEV has no tiles
  OpenTopoMap,
  EsriImagery,
  Sentinel2,
];

/** The maps, made with the server's keys (the Worker); the app makes them with none. */
export const createMapSources = (keys: MapKeys = {}): MapSource[] => MAP_SOURCE_CLASSES.map((C) => new C(keys));

/** The maps as the app has them: no keys. */
export const MAP_SOURCES = createMapSources();

export type * from './types';
export type { Outline } from './outline';
export { COUNTRY_OUTLINES } from './outlines';
