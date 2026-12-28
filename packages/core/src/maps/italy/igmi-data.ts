// Italy's topo map drawn by us from IGMI's national database (DBSN), as vector tiles we build and host
// (pipeline/packs/build_igmi_map.py, docs/PLAN-italy-map.md): contour lines, rock, scree, heights, paths, sharp at
// every zoom and without the logo of IGMI's own tiles. Its ground ends where our data ends, so IGMI's own map (under
// it) shows in the slivers along the border, and where our tile set is missing.
import type { MapSource } from '../types';
import { ITALY_DRAWN } from './outline';

export class IgmiData implements MapSource {
  readonly id = 'igmi-topo';
  readonly name = 'IGMI redrawn';
  readonly provider = { name: 'IGMI (Istituto Geografico Militare), drawn by Whitelark', url: 'https://www.igmi.org' };
  readonly attribution = '© IGMI, DBSN (ODbL)';
  readonly terms = {
    licence: { name: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' },
    source: 'https://igmi.esercito.difesa.it/servizi/database-di-sintesi-nazionale/',
    packable: true,
    note: 'Our tiles are a database made from it: under the ODbL too',
  };
  readonly outline = ITALY_DRAWN;
  // Takes the slivers between the outlines. It covers nothing of the neighbours': its ground ends at the exact border.
  readonly growKm = 1;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: {
      tiles: { tileset: 'igmi-topo', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 },
      packKb: { 7: 60, 8: 220, 9: 190, 10: 70, 11: 75, 12: 48, 13: 33, 14: 20 },
    },
  };
  readonly under = ['igmi'];
  readonly note = "Italy's map, drawn by us from IGMI's data; IGMI's own map along the border";
}
