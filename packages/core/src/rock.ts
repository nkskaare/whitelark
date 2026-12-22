// Rock drawn from LiDAR terrain (docs/PLAN-rock.md, pipeline/packs/build_rock.py): pen strokes in the Swiss
// manner, as vector tiles to lie close in over the topo maps we draw ourselves (mapStack.ts `takesRock`). A trial over one massif.
import type { BBox } from './domain';
import type { TilesetTiles } from './tileSources';

export type RockArea = {
  id: string;
  name: string;
  bounds: BBox;
  attribution: string;
  tiles: TilesetTiles;
};

export const ROCK: RockArea[] = [
  {
    id: 'aravis',
    name: 'Pointe Percée (Aravis)',
    bounds: { south: 45.905, west: 6.505, north: 45.995, east: 6.605 },
    attribution: 'Rock drawn by Whitelark from LiDAR HD © IGN',
    tiles: { tileset: 'rock-aravis', vector: true, tileSize: 512, minzoom: 13, maxzoom: 16 },
  },
];

/** The drawn rock in an area. */
export const rockIn = (area: BBox) =>
  ROCK.filter(
    ({ bounds: b }) => b.west < area.east && b.east > area.west && b.south < area.north && b.north > area.south,
  );
