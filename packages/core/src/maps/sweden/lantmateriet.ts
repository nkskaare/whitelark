// Sweden's topo map drawn by us from Lantmäteriet's 1:10,000 data (Topografi 10; zoomed out, its Topografi 250 and 1M),
// as vector tiles we build and host (pipeline/packs/build_lantmateriet_map.py, docs/PLAN-sweden-map.md): contour lines
// every 5 m, glaciers, bogs, summer and winter trails, huts. Lantmäteriet's own free tiles end with 2026. Where our tiles can't be reached, OpenTopoMap
// shows. Offline packs keep pictures, so none of it is in them yet.
import type { MapSource } from '../types';
import { SWEDEN } from './outline';

export class Lantmateriet implements MapSource {
  readonly id = 'lantmateriet-topo';
  readonly name = 'Lantmäteriet';
  readonly provider = { name: 'Lantmäteriet, drawn by Whitelark', url: 'https://www.lantmateriet.se' };
  readonly attribution = '© Lantmäteriet (CC BY 4.0)';
  readonly terms = {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source: 'https://geotorget.lantmateriet.se/geodataprodukter/topografi-10-nedladdning-vektor',
    packable: false,
    note: 'The licence allows offline use; packs only hold pictures so far',
  };
  readonly outline = SWEDEN;
  // The outline is coarse (1.5 km): grown, so no tile along the border is left out. The map's ground ends with its data.
  readonly growKm = 3;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { tileset: 'lantmateriet-topo', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 } },
  };
  readonly note = "Sweden's map, drawn by us from Lantmäteriet's 1:10,000 data";
}
