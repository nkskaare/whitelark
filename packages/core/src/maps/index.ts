// The base maps, one file each in a folder per country (README.md, "Adding a map"). The order is Auto's: the first is
// on top where two meet, for every kind (topo, grey, satellite). World maps last: the base of their kinds.
import { BasemapAt } from './austria/basemap-at';
import { Bev } from './austria/bev';
import { BevTopo } from './austria/bev-topo';
import { IgnData } from './france/ign-data';
import { IgnOrtho } from './france/ign-ortho';
import { EsriImagery } from './global/esri';
import { OpenTopoMap } from './global/opentopomap';
import { Sentinel2 } from './global/sentinel2';
import { IgmiData } from './italy/igmi-data';
import { Igmi } from './italy/igmi';
import { Kartverket } from './norway/kartverket';
import { KartverketData } from './norway/kartverket-data';
import { Lantmateriet } from './sweden/lantmateriet';
import { Swisstopo } from './switzerland/swisstopo';
import { SwisstopoData } from './switzerland/swisstopo-data';
import { SwisstopoOrtho } from './switzerland/swisstopo-ortho';
import type { MapClass, MapSource, MapKeys } from './types';

export const MAP_CLASSES: MapClass[] = [
  KartverketData, // our own drawing of Norway, over Kartverket's own map, which shows on Svalbard and where ours is missing
  Kartverket,
  Lantmateriet, // our own drawing of its data, under Kartverket, which is empty past Norway
  SwisstopoData, // our own drawing of swisstopo's data, over swisstopo's own map
  IgnData, // our own drawing of France
  IgnOrtho, // the photos, of all of France
  SwisstopoOrtho, // the photos, under IGN's: it goes a little past the border
  IgmiData, // our own drawing of IGMI's data, over IGMI's own map, which shows along the border and where ours is missing
  BevTopo, // our own drawing of BEV's data, over BEV's own map, which shows from zoom 12
  Swisstopo, // goes 2 km past the border: under our drawings of its neighbours, over their own maps
  Igmi,
  Bev,
  BasemapAt, // under BEV, where BEV has no tiles
  OpenTopoMap,
  EsriImagery,
  Sentinel2,
];

/** The maps, made with the server's keys (the Worker); the app makes them with none. */
export const createMaps = (keys: MapKeys = {}): MapSource[] => MAP_CLASSES.map((C) => new C(keys));

/** The maps as the app has them: no keys. */
export const MAPS = createMaps();

export type * from './types';
export type { Outline } from './outline';
export { COUNTRY_OUTLINES } from './outlines';
