// OpenTopoMap: an open topo map of the whole world, from OpenStreetMap and SRTM. Under every national map in Auto (and
// under each picked by name), and a map of its own. Its tile policy asks for light use and no bulk downloads, so it is
// not packed.
import type { MapSource } from '../types';

export class OpenTopoMap implements MapSource {
  readonly id = 'opentopomap';
  readonly name = 'OpenTopoMap';
  readonly provider = { name: 'OpenTopoMap', url: 'https://opentopomap.org' };
  readonly attribution = 'Map: © OpenStreetMap contributors, SRTM · style © OpenTopoMap (CC BY-SA)';
  readonly terms = {
    licence: { name: 'CC BY-SA 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0/' },
    source: 'https://opentopomap.org/about',
    packable: false,
    note: 'Tile policy: light use, no bulk downloads',
  };
  readonly baseFor: MapSource['baseFor'] = ['topo', 'grey', 'winter'];
  readonly hillshade = false;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { url: 'https://tile.opentopomap.org/{z}/{x}/{y}.png', tileSize: 256, maxzoom: 17 } },
  };
  readonly note = 'Open topo map for everywhere; the national maps are finer';
}
