// Switzerland's topo map from swisstopo's vector tiles, as a tile set we build and host (pipeline/packs/build_swisstopo_map.py,
// docs/PLAN-switzerland-map.md): the drawn rock and scree of its national maps, contour lines, trails by grade, sharp at every
// zoom. Its ground ends at the border of Switzerland and Liechtenstein, so swisstopo's own map (under it) shows in the slivers
// along it, and where our tile set is missing.
import type { MapSource } from '../types';
import { SWITZERLAND_EXACT } from './outline';

export class SwisstopoData implements MapSource {
  readonly id = 'swisstopo-topo';
  readonly name = 'swisstopo (vector)';
  readonly provider = {
    name: 'Whitelark, based on data from swisstopo (Federal Office of Topography)',
    url: 'https://www.swisstopo.admin.ch',
  };
  readonly attribution = '© swisstopo';
  readonly terms = {
    licence: { name: 'swisstopo open government data (free, with credit)' },
    source: 'https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices',
    packable: true,
  };
  readonly outline = SWITZERLAND_EXACT;
  readonly growKm = 0;
  readonly hillshade = true;
  // `packKb` is a guess on the high side, as the set isn't on the live bucket yet: swisstopo's own tiles that it is made
  // from, measured 2026-12-28 at Zermatt and Davos.
  readonly variants: MapSource['variants'] = {
    topo: {
      tiles: { tileset: 'swisstopo-topo', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 },
      packKb: { 7: 120, 8: 70, 9: 50, 10: 90, 11: 280, 12: 200, 13: 110, 14: 85 },
    },
  };
  readonly under = ['swisstopo'];
  readonly note = 'Vector map based on data from swisstopo';
}
