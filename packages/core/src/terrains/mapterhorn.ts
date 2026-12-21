import { AUSTRIA } from '../maps/austria/outline';
import { FRANCE } from '../maps/france/outline';
import { ITALY } from '../maps/italy/outline';
import { SWEDEN } from '../maps/sweden/outline';
import { SWITZERLAND } from '../maps/switzerland/outline';
import type { TerrainSource } from './types';

/**
 * Mapterhorn: open national terrain models joined into one set (swissALTI3D, IGN's LiDAR HD and RGE ALTI, Lantmäteriet's
 * in Sweden, Austria's, Italy's regions, and TINITALY's 10 m where a region has none). Used where the worldwide set has
 * only the 25 m EU-DEM, which rounds off ridges and walls and has false steps in Sweden, and in Austria, whose summits
 * it has closer to their surveyed heights than the 10 m data there. Norway stays on that (docs/PLAN-terrain.md).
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
  area: { outlines: [ITALY, SWITZERLAND, AUSTRIA, FRANCE, SWEDEN], fadeKm: { from: 1, to: 4 } },
};
