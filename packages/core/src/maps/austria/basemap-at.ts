// Austria's open web map: streets, paths, names, rock and glacier, no contour lines; under BEV, which has only zooms 8
// to 15. The sharp version (512 px tiles drawn at 256). White past Austria, its
// orthophoto (30 cm) too: kept 100 m inside it.
import type { MapSource } from '../types';
import { AUSTRIA } from './outline';

const wmts = (layer: string, ext: string) =>
  `https://mapsneu.wien.gv.at/basemap/${layer}/normal/google3857/{z}/{y}/{x}.${ext}`;

export class BasemapAt implements MapSource {
  readonly id = 'basemap-at';
  readonly name = 'basemap.at';
  readonly provider = { name: 'basemap.at (the Austrian states and cities)', url: 'https://basemap.at' };
  readonly attribution = 'Map: basemap.at (CC BY 4.0)';
  readonly terms = {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source: 'https://basemap.at',
    packable: true,
  };
  readonly outline = AUSTRIA;
  readonly growKm = -0.1;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: {
      tiles: { url: wmts('bmaphidpi', 'jpeg'), tileSize: 256, maxzoom: 19 },
      packKb: [51, 46, 36, 34],
      note: "Austria's open web map: streets, paths and names, no contour lines",
    },
    grey: {
      tiles: { url: wmts('bmapgrau', 'png'), tileSize: 256, maxzoom: 19 },
      packKb: [23, 21, 16, 17],
      note: "Austria's open web map in grey, no contour lines",
    },
    satellite: {
      tiles: { url: wmts('bmaporthofoto30cm', 'jpeg'), tileSize: 256, maxzoom: 19 },
      attribution: 'Imagery: basemap.at',
      note: "Austria's aerial photos, 30 cm",
    },
  };
  readonly note = "Austria's open web map";
}
