// Norway's topo map drawn by us from Kartverket's open data (N50, contour lines made from its 1 m terrain model, marked
// winter routes), as vector tiles we build and host (pipeline/packs/build_kartverket_map.py, docs/PLAN-norway-map.md).
// Kartverket's own tiles (kartverket.ts) lie under it: they show on Svalbard and Jan Mayen, and where our tile set is
// missing, and are what offline packs hold.
import type { MapSource } from '../types';
import { NORWAY_DRAWN } from './outline';

export class KartverketData implements MapSource {
  readonly id = 'kartverket-n50';
  readonly name = 'Kartverket (vector)';
  readonly provider = { name: 'Kartverket, drawn by Whitelark', url: 'https://www.kartverket.no' };
  readonly attribution = '© Kartverket (CC BY 4.0)';
  readonly terms = {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source: 'https://kartkatalog.geonorge.no/metadata/ea192681-d039-42ec-b1bc-f3ce04c189ac',
    packable: false,
    note: 'The licence allows offline use; packs only hold pictures so far',
  };
  readonly outline = NORWAY_DRAWN;
  // Takes the slivers between the outlines. It covers nothing of the neighbours': its ground ends at the exact border.
  readonly growKm = 1;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { tileset: 'kartverket-n50', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 } },
  };
  readonly under = ['kartverket'];
  readonly note =
    "Norway's topo map, drawn by us from Kartverket's 1:50,000 data and laser-scanned terrain; Kartverket's own map on Svalbard and in offline packs";
}
