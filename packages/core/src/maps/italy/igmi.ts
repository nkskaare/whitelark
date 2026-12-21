// Italy's topo map from IGMI, the national survey ("Bart on Let", from its national database DBSN): contour lines,
// rock, spot heights, paths (docs/PLAN-italy.md, F). A faint IGM logo is stamped on each tile. IGMI sends no CORS
// header, so its tiles come through our Worker, cached at the edge. `key=4243` is the layer's number in IGMI's public
// WMTS template, the same for everyone, not a secret. Past Italy its tiles are white: kept to Italy's outline.
import type { MapSource } from '../types';
import { ITALY } from './outline';

export class Igmi implements MapSource {
  readonly id = 'igmi';
  readonly name = 'IGMI';
  readonly provider = { name: 'IGMI (Istituto Geografico Militare)', url: 'https://www.igmi.org' };
  readonly attribution = '© IGM (CC BY 4.0)';
  readonly terms = {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source: 'IGMI, "Dati di elevato valore"',
    packable: true,
    note: 'Commercial use allowed',
  };
  readonly outline = ITALY;
  readonly growKm = 0;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: {
      tiles: {
        relay: 'igmi',
        upstream: 'https://igmi.esercito.difesa.it/porta-magna/wmts/xyz/?iz={z}&ix={x}&iy={y}&key=4243',
        tileSize: 256,
        minzoom: 5, // further out the logo is all there is to see; our own map (igmi-data.ts) covers those zooms
        maxzoom: 16,
      },
      packKb: [105, 110, 100, 75],
    },
  };
  readonly note = "Italy's map from IGMI, the national survey";
}
