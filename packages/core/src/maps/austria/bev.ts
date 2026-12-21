// Austria's national map from BEV as pictures: the 1:250 000 (KM250-R) to zoom 12, the 1:50 000 (KM50-R, the ÖK 50) from
// 13, where its text gets readable. In Auto our own drawing (bev-topo.ts) lies over it to zoom 12, as a picture's text is too
// small there. Offline packs hold this one at every zoom. Cut into one tile set by pipeline/packs/build_bev_map.py, hosted by us
// (docs/PLAN-tilesets.md). Relief drawn in. basemap.at under it, where BEV has no tiles (below zoom 8, or where our
// tile set can't be reached). Past the border BEV's sheets are empty, and Natural Earth's border is off by a kilometre
// or more in places: kept 1.5 km inside Austria, where the map under it shows.
import type { MapSource } from '../types';
import { AUSTRIA } from './outline';

export class Bev implements MapSource {
  readonly id = 'bev';
  readonly name = 'BEV';
  readonly provider = { name: 'BEV (Bundesamt für Eich- und Vermessungswesen)', url: 'https://www.bev.gv.at' };
  readonly attribution = '© BEV (CC BY 4.0)';
  readonly terms = {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source: 'https://www.bev.gv.at (open data: KM50-R, KM250-R)',
    packable: true,
  };
  readonly outline = AUSTRIA;
  readonly growKm = -1.5;
  readonly hillshade = false;
  readonly variants: MapSource['variants'] = {
    topo: {
      tiles: { tileset: 'bev-oek', tileSize: 256, minzoom: 8, maxzoom: 15 },
      packKb: [28, 31, 31, 29],
    },
    grey: { desaturate: true, note: "Austria's national map, greyscale" },
  };
  readonly under = ['basemap-at'];
  readonly note = "Austria's national map: 1:250 000, and 1:50 000 from zoom 13; basemap.at where BEV has no tiles";
}
