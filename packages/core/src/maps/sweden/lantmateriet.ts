// Sweden's topo map drawn by us from Lantmäteriet's 1:10,000 data (Topografi 10; zoomed out, its Topografi 250 and 1M),
// as vector tiles we build and host (pipeline/packs/build_lantmateriet_map.py, docs/PLAN-sweden-map.md): contour lines
// every 5 m, glaciers, bogs, summer and winter trails, huts. Lantmäteriet's own free tiles end with 2026. Where our tile set is missing,
// OpenTopoMap shows. Offline packs keep pictures, so none of it is in them yet.
import type { MapSource } from '../types';
import { SWEDEN_DRAWN } from './outline';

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
  readonly outline = SWEDEN_DRAWN;
  // Takes the slivers between the outlines. It covers nothing of the neighbours': its ground ends at the exact border.
  readonly growKm = 1;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { tileset: 'lantmateriet-topo', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 } },
  };
  readonly note = "Sweden's map, drawn by us from Lantmäteriet's 1:10,000 data";
}
