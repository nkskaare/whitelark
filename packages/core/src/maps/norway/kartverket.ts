// Norway's topo map from Kartverket, colour and grey, straight from Kartverket's tile cache. Its tiles are empty past
// Norway, so it is not cut at the border: drawn wherever it has tiles, under our own drawing
// (kartverket-data.ts) in Auto.
import type { MapSource } from '../types';
import { NORWAY } from './outline';

const cache = (layer: string) =>
  `https://cache.kartverket.no/v1/wmts/1.0.0/${layer}/default/webmercator/{z}/{y}/{x}.png`;

export class Kartverket implements MapSource {
  readonly id = 'kartverket';
  readonly name = 'Kartverket';
  readonly provider = { name: 'Kartverket', url: 'https://www.kartverket.no' };
  readonly attribution = '© Kartverket';
  readonly terms = {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source: 'https://www.kartverket.no (open data, CC BY 4.0)',
    packable: true,
  };
  readonly outline = NORWAY;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { url: cache('topo'), tileSize: 256, maxzoom: 18 }, packKb: [16, 17, 16, 8] },
    grey: {
      tiles: { url: cache('topograatone'), tileSize: 256, maxzoom: 18 },
      packKb: [16, 15, 15, 8],
    },
  };
  readonly note = "Norway's topo map";
}
