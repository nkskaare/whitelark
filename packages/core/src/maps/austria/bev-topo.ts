// Austria zoomed out, drawn by us from the data behind BEV's 1:500 000 and 1:250 000 maps, as vector tiles we build and
// host (pipeline/packs/build_bev_topo.py, docs/PLAN-austria.md): BEV's picture maps shrink their text with the map, so
// below zoom 12 it was too small to read. Drawn to there (`drawnTo`); from there BEV's own 1:50 000, under it, shows,
// for which BEV has no complete vector data yet. BEV also shows where our tile set can't be reached. Offline packs keep
// pictures, so they take BEV's at every zoom.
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
    source: 'https://data.bev.gv.at (open data: KM250-V, KM500-V)',
    packable: false,
    note: 'Its terms allow it, but packs keep pictures, not vector tiles',
  };
  readonly outline = AUSTRIA;
  readonly growKm = 0;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { tileset: 'bev-topo', vector: true, tileSize: 512, minzoom: 4, maxzoom: 12, drawnTo: 12.3 } },
  };
  readonly under = ['basemap-at', 'bev'];
  readonly note = "Austria's map, drawn by us from BEV's data when zoomed out; BEV's own 1:50 000 from zoom 12";
}
