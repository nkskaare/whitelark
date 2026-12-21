// Italy's topo map drawn by us from IGMI's national database (DBSN), as vector tiles we build and host
// (pipeline/packs/build_igmi_map.py, docs/PLAN-italy-map.md): contour lines, rock, scree, heights, paths, sharp at
// every zoom and without the logo of IGMI's own tiles. Its ground ends where our data ends, so IGMI's own map (under
// it) shows in the provinces not built yet, and where our tile set can't be reached. Offline packs keep pictures, so
// they take IGMI's own map.
import type { MapSource } from '../types';
import { ITALY } from './outline';

export class IgmiData implements MapSource {
  readonly id = 'igmi-topo';
  readonly name = 'IGMI redrawn';
  readonly provider = { name: 'IGMI (Istituto Geografico Militare), drawn by Whitelark', url: 'https://www.igmi.org' };
  readonly attribution = '© IGMI, DBSN (ODbL)';
  readonly terms = {
    licence: { name: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' },
    source: 'https://www.igmi.org/it/dbsn-database-di-sintesi-nazionale',
    packable: false,
    note: 'Our tiles are a database made from it: under the ODbL too',
  };
  readonly outline = ITALY;
  readonly growKm = 0;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { tileset: 'igmi-topo', vector: true, tileSize: 512, minzoom: 8, maxzoom: 14 } },
  };
  readonly under = ['igmi'];
  readonly note =
    "Italy's map, drawn by us from IGMI's data (so far: Aosta Valley and South Tyrol); IGMI's own map elsewhere";
}
