import { AUSTRIA } from '../maps/austria/outline';
import { FRANCE } from '../maps/france/outline';
import { ITALY } from '../maps/italy/outline';
import { NORWAY } from '../maps/norway/outline';
import { SWEDEN } from '../maps/sweden/outline';
import { SWITZERLAND } from '../maps/switzerland/outline';
import type { TerrainOutline, TerrainSource } from './types';

/**
 * The sea along Norway's coast, drawn by hand (about 5 km coarse): Natural Earth's Norway lacks the small islands, up to
 * 45 km out (Røst, Træna, Utsira). Without it their terrain would be mixed with the worldwide set's. [lon, lat].
 */
const NORWAYS_COAST: TerrainOutline = {
  id: 'no-coast',
  name: "Norway's coast",
  rings: [
    [
      // Northwards out at sea, from the Swedish border to the Russian.
      ...([
        [10.6, 58.85],
        [8.6, 57.9],
        [7.0, 57.7],
        [5.2, 58.3],
        [4.4, 59.2],
        [4.2, 60.8],
        [4.2, 61.6],
      ] as const),
      ...([
        [4.7, 62.4],
        [6.0, 63.1],
        [7.8, 63.8],
        [8.8, 64.4],
        [10.4, 65.4],
        [11.3, 66.4],
        [11.4, 67.8],
      ] as const),
      ...([
        [13.0, 68.5],
        [15.0, 69.6],
        [17.5, 70.3],
        [20.5, 70.7],
        [23.5, 71.4],
        [26.0, 71.5],
        [29.0, 71.2],
      ] as const),
      // And back on land, inside the heads of the fjords.
      ...([
        [31.6, 70.6],
        [31.6, 70.0],
        [30.0, 69.5],
        [28.0, 69.9],
        [25.0, 69.8],
        [22.0, 69.5],
        [20.5, 69.0],
      ] as const),
      ...([
        [18.5, 68.1],
        [16.0, 67.0],
        [14.8, 66.1],
        [13.0, 64.8],
        [12.0, 63.5],
        [9.0, 62.4],
        [8.2, 61.2],
      ] as const),
      ...([
        [7.6, 60.0],
        [8.0, 59.0],
        [9.8, 59.4],
        [10.8, 60.0],
        [11.4, 59.2],
        [11.3, 58.8],
        [10.6, 58.85],
      ] as const),
    ].map(([lon, lat]) => [lon, lat]),
  ],
};

/**
 * Mapterhorn: open national terrain models joined into one set (swissALTI3D, IGN's LiDAR HD and RGE ALTI, Lantmäteriet's
 * in Sweden, Kartverket's 1 m model in Norway, Austria's, Italy's regions, and TINITALY's 10 m where a region has none). Used where the worldwide set has
 * only the 25 m EU-DEM, which rounds off ridges and walls and has false steps in Sweden, and in Austria, whose summits
 * it has closer to their surveyed heights than the 10 m data there; and in Norway, where the worldwide set has 10 m data,
 * and stands 30 to 60 m too high on Svalbard and Jan Mayen (docs/PLAN-terrain.md, docs/PLAN-lidar.md).
 */
export const MAPTERHORN: TerrainSource = {
  id: 'mapterhorn',
  name: 'Mapterhorn',
  provider: { name: 'Mapterhorn', url: 'https://mapterhorn.com' },
  attribution: 'Terrain: © Mapterhorn (mapterhorn.com/attribution)',
  terms: {
    licence: {
      name: "Each source's own, CC BY 4.0 or as free",
      url: 'https://mapterhorn.com/attribution',
    },
    source: 'https://mapterhorn.com/faq/',
    packable: true,
    note: 'Free to use, keep offline and host ourselves; no rate limit (2026-12-21). Bulk downloads: its PMTiles files',
  },
  // Finer still in places (to 17), but 15 of our 256 px tiles is as fine as the map asks for: its 14.
  tiles: { url: 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp', tileSize: 512, minzoom: 7, maxzoom: 14 },
  area: { outlines: [ITALY, SWITZERLAND, AUSTRIA, FRANCE, SWEDEN, NORWAY, NORWAYS_COAST], fadeKm: { from: 1, to: 4 } },
};
