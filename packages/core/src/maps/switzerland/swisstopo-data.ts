// Switzerland's topo map from swisstopo's vector tiles, as a tile set we build and host (pipeline/packs/build_swisstopo_map.py,
// docs/PLAN-switzerland-map.md): the drawn rock and scree of its national maps, contour lines, trails by grade, sharp at every
// zoom. Its ground ends at the border of Switzerland and Liechtenstein, so swisstopo's own map (under it) shows in the slivers
// along it, and where our tile set is missing. Offline packs keep pictures, so they take swisstopo's own map.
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
    packable: false,
    note: 'Its terms allow it, but packs keep pictures, not vector tiles',
  };
  readonly outline = SWITZERLAND_EXACT;
  readonly growKm = 0;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { tileset: 'swisstopo-topo', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 } },
  };
  readonly under = ['swisstopo'];
  readonly note = 'Vector map based on data from swisstopo';
}
