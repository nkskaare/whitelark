// Austria's topo map drawn by us from BEV's data, as vector tiles we build and host (pipeline/packs/build_bev_topo.py,
// docs/PLAN-austria.md): its landscape model and the 1:50 000's forest and contour lines zoomed in, its 1:250 000 and 1:500 000
// zoomed out. Sharp and readable at every zoom, and much smaller than pictures.
// It is drawn at every zoom. Where paper maps are preferred it ends at zoom 12.3 (`drawnTo`): from there BEV's own 1:50 000
// (bev.ts), under it, shows. Its rock strokes and marked trails are open data for ten sheets only; elsewhere ours has bare
// ground. BEV's map also shows where our tile set is missing.
// The set is named for its finest zoom: the first one, `bev-topo`, ended at 12, and must not pass for this one.
import type { MapSource } from '../types';
import { AUSTRIA } from './outline';

export class BevTopo implements MapSource {
  readonly id = 'bev-topo';
  readonly name = 'BEV (vector)';
  readonly provider = {
    name: 'Whitelark, based on data from BEV (Bundesamt für Eich- und Vermessungswesen)',
    url: 'https://www.bev.gv.at',
  };
  readonly attribution = '© BEV (CC BY 4.0)';
  readonly terms = {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source: 'https://data.bev.gv.at (open data: Digitales Landschaftsmodell, KM50-V, KM250-V, KM500-V)',
    packable: true,
  };
  readonly outline = AUSTRIA;
  readonly growKm = 0;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: {
      tiles: { tileset: 'bev-topo-14', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14, drawnTo: 12.3 },
      // Zooms 13 and 14 with room for the rock and scree the set gets when it is next uploaded.
      packKb: { 7: 40, 8: 40, 9: 65, 10: 40, 11: 33, 12: 16, 13: 50, 14: 24 },
    },
  };
  readonly under = ['basemap-at', 'bev'];
  readonly note = 'Vector map based on data from BEV';
}
