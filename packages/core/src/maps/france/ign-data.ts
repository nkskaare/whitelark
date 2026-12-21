// France's topo map drawn by us from IGN's open databases (BD TOPO, contour lines, OCS GE), as vector tiles we build and
// host (pipeline/packs/build_ign_map.py, docs/PLAN-france.md): contour lines every 10 m, bare ground, glaciers, paths,
// signed walking routes, huts, lifts. Rock, scree, cliffs and the heights at the summits' names are OpenStreetMap's: IGN
// has none of them as open data. Plan IGN (under it) shows where our tile set can't be reached. The app asks that
// once, by the set's coarsest tile, so the set must hold all of France: a part of it leaves the rest white. Offline
// packs keep pictures, so they don't take it.
import type { MapSource } from '../types';
import { FRANCE } from './outline';

export class IgnData implements MapSource {
  readonly id = 'ign-topo';
  readonly name = 'IGN redrawn';
  readonly provider = {
    name: "IGN (Institut national de l'information géographique), drawn by Whitelark",
    url: 'https://www.ign.fr',
  };
  readonly attribution = '© IGN, BD TOPO (Etalab 2.0), © OpenStreetMap contributors (ODbL)';
  readonly terms = {
    // The tiles hold a part of OpenStreetMap's database, so they are under its licence; IGN's is Etalab 2.0.
    licence: { name: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' },
    source: 'https://cartes.gouv.fr/cgu',
    packable: false,
  };
  readonly outline = FRANCE;
  readonly growKm = 0;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { tileset: 'ign-topo', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 } },
  };
  readonly under = ['ign'];
  readonly note = "France's map, drawn by us from IGN's data; Plan IGN where ours can't be reached";
}
