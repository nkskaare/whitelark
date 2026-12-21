// France's topo map drawn by us from IGN's open databases (BD TOPO, contour lines, OCS GE), as vector tiles we build and
// host (pipeline/packs/build_ign_map.py, docs/PLAN-france.md): contour lines every 10 m, bare ground, glaciers, paths,
// signed walking routes, huts, lifts. Rock, scree, cliffs and the heights at the summits' names are OpenStreetMap's: IGN
// has none of them as open data. Only the French Alps so far: OpenTopoMap shows in the rest of France, and where our
// tile set can't be reached. The app asks that once, by the set's coarsest tile, so the set must hold all of its
// outline: a part of it leaves the rest white. Offline packs keep pictures, so they don't take it.
import type { MapSource } from '../types';
import { FRENCH_ALPS } from './outline';

export class IgnData implements MapSource {
  readonly id = 'ign-topo';
  readonly name = 'IGN';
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
  readonly outline = FRENCH_ALPS;
  // Takes the slivers between the outlines. It covers nothing of the neighbours': its ground ends at the exact border.
  readonly growKm = 1;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: { tiles: { tileset: 'ign-topo', vector: true, tileSize: 512, minzoom: 4, maxzoom: 14 } },
  };
  readonly note = "The French Alps, drawn by us from IGN's and OpenStreetMap's data";
}
