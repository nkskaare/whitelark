// Austria's topo map drawn by us from BEV's data, as vector tiles we build and host (pipeline/packs/build_bev_topo.py,
// docs/PLAN-austria.md): its landscape model and the 1:50 000's forest and contour lines zoomed in, its 1:250 000 and 1:500 000
// zoomed out. Sharp and readable at every zoom, and much smaller than pictures.
// In Auto it is drawn to zoom 12.3 (`drawnTo`): from there BEV's own 1:50 000 (bev.ts), under it, shows, whose rock, scree
// and marked trails no open vector data has. Picked by name, it is drawn at every zoom. BEV's map also shows where our
// tile set can't be reached, and is what offline packs hold: they keep pictures.
// The set is named for its finest zoom: the first one, `bev-topo`, ended at 12, and must not pass for this one.
import type { MapSource } from '../types';
import { AUSTRIA } from './outline';

export class BevTopo implements MapSource {
  readonly id = 'bev-topo';
  readonly name = 'BEV redrawn';
  readonly provider = {
    name: 'BEV (Bundesamt für Eich- und Vermessungswesen), drawn by Whitelark',
    url: 'https://www.bev.gv.at',
  };
  readonly attribution = '© BEV (CC BY 4.0)';
  readonly terms = {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source: 'https://data.bev.gv.at (open data: Digitales Landschaftsmodell, KM50-V, KM250-V, KM500-V)',
    packable: false,
    note: 'Its terms allow it, but packs keep pictures, not vector tiles',
  };
  readonly outline = AUSTRIA;
  readonly growKm = 0;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { tileset: 'bev-topo-14', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14, drawnTo: 12.3 } },
  };
  readonly under = ['basemap-at', 'bev'];
  readonly note =
    "Austria's map, drawn by us from BEV's data at every zoom, with every building, but without BEV's rock drawing";
}
