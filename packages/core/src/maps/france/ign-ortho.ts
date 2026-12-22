// IGN's aerial photos of France (BD ORTHO), straight from IGN's open WMTS on the Géoplateforme: no key, CORS open, no
// rate limit (cartes.gouv.fr). Zoomed in, its tiles are white a little past the border: cut at IGN's own border, over
// Esri's. IGN's topo map is our own drawing of its data (ign-data.ts). Not in packs until IGN's terms for tiles kept on a device are read
// (docs/PLAN-france.md, decision I).
import type { MapSource } from '../types';
import { FRANCE_DRAWN } from './outline';

export class IgnOrtho implements MapSource {
  readonly id = 'ign-ortho';
  readonly name = 'IGN orthophoto';
  readonly provider = { name: "IGN (Institut national de l'information géographique)", url: 'https://www.ign.fr' };
  readonly attribution = 'Imagery: © IGN, BD ORTHO (Etalab 2.0)';
  readonly terms = {
    licence: { name: 'Licence Ouverte (Etalab 2.0)', url: 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/' },
    source: 'https://cartes.gouv.fr/cgu',
    packable: false,
    note: "Tiles kept on a device: the Géoplateforme's terms not read yet",
  };
  readonly outline = FRANCE_DRAWN;
  readonly growKm = 0; // white past the border
  readonly hillshade = false;
  readonly variants: MapSource['variants'] = {
    satellite: {
      tiles: {
        url: 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg',
        tileSize: 256,
        maxzoom: 19,
      },
    },
  };
  readonly note = "France's aerial photos";
}
