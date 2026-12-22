// Switzerland's aerial photos (SWISSIMAGE) from swisstopo: 10 cm in the valleys, 25 cm in the Alps. Past the border it
// has only satellite pictures of 5 m from 2004–05, where the neighbours' photos and Esri's are better: so a map of its
// own, cut close to the border, where swisstopo's topo map (swisstopo.ts) goes 2 km past it.
import type { MapSource } from '../types';
import { SWITZERLAND_EXACT } from './outline';

export class SwisstopoOrtho implements MapSource {
  readonly id = 'swisstopo-ortho';
  readonly name = 'swisstopo orthophoto';
  readonly provider = { name: 'swisstopo (Federal Office of Topography)', url: 'https://www.swisstopo.admin.ch' };
  readonly attribution = 'Imagery: © swisstopo';
  readonly terms = {
    licence: {
      name: 'swisstopo open government data (free, with credit)',
      url: 'https://www.swisstopo.admin.ch/en/conditions-geodata',
    },
    source: 'https://www.geo.admin.ch/en/general-terms-of-use-fsdi',
    packable: true,
    note: 'Offline use through the download service (the PMTiles archive), not the WMTS',
  };
  readonly outline = SWITZERLAND_EXACT;
  // Covers the slivers along the neighbours' photos. The sharp photos go about that far past the border.
  readonly growKm = 0.9;
  readonly hillshade = false;
  readonly variants: MapSource['variants'] = {
    satellite: {
      tiles: {
        url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg',
        tileSize: 256,
        maxzoom: 20,
      },
      packTiles: {
        pmtiles:
          'https://data.geo.admin.ch/ch.swisstopo.swissimage/swissimage/ch.swisstopo.swissimage_3857_0.5.pmtiles',
        tileSize: 256,
        maxzoom: 18,
      },
      packKb: [24, 21, 24, 24],
    },
  };
  readonly note = "Switzerland's aerial photos, 10 to 25 cm";
}
