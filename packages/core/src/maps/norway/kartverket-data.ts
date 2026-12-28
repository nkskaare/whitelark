// Norway's topo map drawn by us from Kartverket's open data (N50, contour lines made from its 1 m terrain model, marked
// winter routes), as vector tiles we build and host (pipeline/packs/build_kartverket_map.py, docs/PLAN-norway-map.md).
// Kartverket's own tiles (kartverket.ts) lie under it: they show on Svalbard and Jan Mayen, and where our tile set is
// missing.
import type { MapSource } from '../types';
import { NORWAY_DRAWN } from './outline';

export class KartverketData implements MapSource {
  readonly id = 'kartverket-n50';
  readonly name = 'Kartverket (vector)';
  readonly provider = { name: 'Whitelark, based on data from Kartverket', url: 'https://www.kartverket.no' };
  readonly attribution = '© Kartverket (CC BY 4.0)';
  readonly terms = {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source: 'https://kartkatalog.geonorge.no/metadata/ea192681-d039-42ec-b1bc-f3ce04c189ac',
    packable: true,
  };
  readonly outline = NORWAY_DRAWN;
  // Takes the slivers between the outlines. It covers nothing of the neighbours': its ground ends at the exact border.
  readonly growKm = 1;
  readonly hillshade = true;
  // `packKb` is worked out, not measured, as the set isn't on the live bucket yet: the build's 14–20 kB per km² in
  // mountains (docs/PLAN-norway-map.md), spread over the zooms as Sweden's.
  readonly variants: MapSource['variants'] = {
    topo: {
      tiles: { tileset: 'kartverket-n50', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 },
      packKb: { 7: 25, 8: 45, 9: 25, 10: 20, 11: 50, 12: 30, 13: 14, 14: 16 },
    },
  };
  readonly under = ['kartverket'];
  readonly note = 'Vector map based on data from Kartverket';
}
