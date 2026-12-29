// Rock drawn from LiDAR terrain (docs/PLAN-rock.md, pipeline/packs/build_rock.py): pen strokes in the Swiss
// manner, as vector tiles to lie close in over the topo maps we draw ourselves (mapStack.ts `takesRock`). A trial over a few small areas.
import type { BBox } from './domain';
import type { TilesetTiles } from './tileSources';

export type RockArea = {
  id: string;
  name: string;
  /** The topo map it is drawn over: that map's 100 m contour lines, trails and names stay on top. */
  map: string;
  bounds: BBox;
  attribution: string;
  tiles: TilesetTiles;
};

export const ROCK: RockArea[] = [
  {
    id: 'haute-savoie',
    name: 'Haute-Savoie',
    map: 'ign-topo',
    bounds: { south: 45.68, west: 5.8, north: 46.41, east: 7.05 },
    attribution: 'Rock by Whitelark, based on LiDAR HD © IGN',
    tiles: { tileset: 'rock-haute-savoie', vector: true, tileSize: 512, minzoom: 13, maxzoom: 14 },
  },
  {
    id: 'kalkkoegel',
    name: 'Kalkkögel',
    map: 'bev-topo',
    bounds: { south: 47.1, west: 11.21, north: 47.17, east: 11.34 },
    attribution: 'Rock by Whitelark, based on ALS DTM and Land Cover © BEV (CC BY 4.0)',
    tiles: { tileset: 'rock-kalkkoegel', vector: true, tileSize: 512, minzoom: 13, maxzoom: 14 },
  },
  {
    id: 'reisskofel',
    name: 'Reißkofel',
    map: 'bev-topo',
    bounds: { south: 46.655, west: 13.09, north: 46.715, east: 13.22 },
    attribution: 'Rock by Whitelark, based on ALS DTM and Land Cover © BEV (CC BY 4.0)',
    tiles: { tileset: 'rock-reisskofel', vector: true, tileSize: 512, minzoom: 13, maxzoom: 14 },
  },
  {
    id: 'galdhopiggen',
    name: 'Galdhøpiggen',
    map: 'kartverket-n50',
    bounds: { south: 61.6, west: 8.2, north: 61.675, east: 8.4 },
    attribution: 'Rock by Whitelark, based on NHM DTM 1 m © Kartverket (CC BY 4.0)',
    tiles: { tileset: 'rock-galdhopiggen', vector: true, tileSize: 512, minzoom: 13, maxzoom: 14 },
  },
  {
    id: 'hurrungane',
    name: 'Hurrungane',
    map: 'kartverket-n50',
    bounds: { south: 61.425, west: 7.78, north: 61.495, east: 7.96 },
    attribution: 'Rock by Whitelark, based on NHM DTM 1 m © Kartverket (CC BY 4.0)',
    tiles: { tileset: 'rock-hurrungane', vector: true, tileSize: 512, minzoom: 13, maxzoom: 14 },
  },
];

/** The drawn rock in an area. */
export const rockIn = (area: BBox) =>
  ROCK.filter(
    ({ bounds: b }) => b.west < area.east && b.east > area.west && b.south < area.north && b.north > area.south,
  );
