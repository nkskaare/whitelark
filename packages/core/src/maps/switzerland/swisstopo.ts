// Switzerland's national maps from swisstopo. They draw the neighbours as fully as Switzerland, so swisstopo lies above
// them in Auto (index.ts) and takes the first 2 km past the border: that meets the Austrian maps (1.5 km short of
// Austria's border) and covers the slivers between two outlines and Natural Earth's errors there (its Liechtenstein
// lacks the north: Ruggell, Schellenberg and Mauren are in Austria by its outline). Relief drawn in. Its tiles reach
// further (5.1–11.5° E, 45.4–48.2° N, into Bavaria and Tyrol); drawn that far, its edge with OpenTopoMap ran through
// Innsbruck, so it is kept to Switzerland's box by name too.
import type { MapSource } from '../types';
import { SWITZERLAND } from './outline';

const wmts = (layer: string, ext = 'jpeg') =>
  `https://wmts.geo.admin.ch/1.0.0/ch.${layer.includes('karto') ? '' : 'swisstopo.'}${layer}/default/current/3857/{z}/{x}/{y}.${ext}`;
/** The same maps as one PMTiles file each, from swisstopo's download service: what its terms ask packs to read. */
const archive = (layer: string) =>
  `https://data.geo.admin.ch/ch.swisstopo.${layer}/${layer}/ch.swisstopo.${layer}_3857_0.5.pmtiles`;

export class Swisstopo implements MapSource {
  readonly id = 'swisstopo';
  readonly name = 'swisstopo';
  readonly provider = { name: 'swisstopo (Federal Office of Topography)', url: 'https://www.swisstopo.admin.ch' };
  readonly attribution = '© swisstopo';
  readonly terms = {
    licence: { name: 'swisstopo open government data (free, with credit)' },
    source: 'https://www.geo.admin.ch (terms of use)',
    packable: true,
    note: 'Offline use through the download service (the PMTiles archives), not the WMTS',
  };
  readonly outline = SWITZERLAND;
  readonly growKm = 2;
  readonly hillshade = false;
  readonly variants: MapSource['variants'] = {
    topo: {
      tiles: { url: wmts('pixelkarte-farbe'), tileSize: 256, maxzoom: 18 },
      packTiles: { pmtiles: archive('pixelkarte-farbe'), tileSize: 256, maxzoom: 18 },
      packKb: [20, 27, 29, 30],
    },
    grey: {
      tiles: { url: wmts('pixelkarte-grau'), tileSize: 256, maxzoom: 18 },
      packTiles: { pmtiles: archive('pixelkarte-grau'), tileSize: 256, maxzoom: 18 },
      packKb: [20, 27, 29, 31],
    },
    // The winter edition (snow-covered look, cable cars and lifts) with the ski and snowshoe routes swisstopo publishes
    // with the Swiss Alpine Club SAC, drawn over it. Online only: offline it exists as 1:25 000 sheets in the Swiss grid
    // (`landeskarte-farbe_winter_25`) and the routes as a GeoPackage, not as web tiles.
    winter: {
      tiles: { url: wmts('pixelkarte-farbe-winter'), tileSize: 256, maxzoom: 18 },
      attribution: '© swisstopo, routes with SAC',
      packable: false,
      over: [
        {
          name: 'Snowshoe routes',
          tiles: { url: wmts('swisstopo-karto.schneeschuhrouten', 'png'), tileSize: 256, maxzoom: 17 },
        },
        { name: 'Ski routes', tiles: { url: wmts('swisstopo-karto.skitouren', 'png'), tileSize: 256, maxzoom: 17 } },
      ],
      note: "Switzerland's winter map, with ski routes (blue dashes) and snowshoe routes (green). Online only",
    },
  };
  readonly note = "Switzerland's topo map";
}
