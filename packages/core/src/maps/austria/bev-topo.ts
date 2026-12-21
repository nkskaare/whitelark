// Austria's topo map drawn by us from BEV's data, as vector tiles we build and host (pipeline/packs/build_bev_topo.py,
// docs/PLAN-austria.md): its landscape model and the 1:50 000's contour lines zoomed in, its 1:250 000 and 1:500 000
// zoomed out, and its forest from ESA WorldCover (BEV's own open forest is too coarse up close). Sharp and readable at every zoom, and a tenth of the pictures' size. BEV's own map (bev.ts) shows where
// our tile set can't be reached, and is what offline packs hold: they keep pictures.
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
  readonly attribution =
    '© BEV (CC BY 4.0) · forest © ESA WorldCover project 2021, contains modified Copernicus Sentinel data (CC BY 4.0)';
  readonly terms = {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source:
      'https://data.bev.gv.at (open data: Digitales Landschaftsmodell, KM50-V, KM250-V, KM500-V); forest: https://esa-worldcover.org',
    packable: false,
    note: 'Its terms allow it, but packs keep pictures, not vector tiles',
  };
  readonly outline = AUSTRIA;
  readonly growKm = 0;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { tileset: 'bev-topo-14', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 } },
  };
  readonly under = ['basemap-at', 'bev'];
  readonly note = "Austria's map, drawn by us from BEV's data; BEV's own map where ours can't be reached";
}
