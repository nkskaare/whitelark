// France's topo map drawn by us from IGN's open databases (BD TOPO, contour lines, OCS GE), as vector tiles we build and
// host (pipeline/packs/build_ign_map.py, docs/PLAN-france.md): contour lines every 10 m, bare ground, glaciers, paths,
// signed walking routes, huts, lifts. The mainland and Corsica. Another map shows under it only where our tile set is
// missing, which the app asks once, by one of its coarsest tiles: so the set must hold all of its outline, or the rest is
// white.
import type { MapSource } from '../types';
import { FRANCE_DRAWN } from './outline';

export class IgnData implements MapSource {
  readonly id = 'ign-topo';
  readonly name = 'IGN';
  readonly provider = {
    name: "Whitelark, based on data from IGN (Institut national de l'information géographique)",
    url: 'https://www.ign.fr',
  };
  readonly attribution = '© IGN, BD TOPO (Etalab 2.0)';
  readonly terms = {
    licence: { name: 'Licence Ouverte (Etalab 2.0)', url: 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/' },
    source: 'https://cartes.gouv.fr/cgu',
    packable: true,
  };
  readonly outline = FRANCE_DRAWN;
  // Takes the slivers between the outlines. It covers nothing of the neighbours': its ground ends at the exact border.
  readonly growKm = 1;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: {
      tiles: { tileset: 'ign-topo', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 },
      packKb: { 7: 75, 8: 325, 9: 245, 10: 125, 11: 75, 12: 43, 13: 31, 14: 30 },
    },
  };
  readonly note = 'Vector map based on data from IGN';
}
