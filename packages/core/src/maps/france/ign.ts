// France's general map from IGN (Plan IGN v2), straight from IGN's open WMTS on the Géoplateforme: no key, CORS open,
// no rate limit (cartes.gouv.fr). Not the 1:25 000 hiking map (SCAN 25 needs a key: docs/PLAN-france.md, question
// 1). No relief of its own and faint contours, so IGN's contour lines are drawn over it, in Auto too. Plan IGN draws
// its neighbours faintly and IGMI's tiles are white past Italy: IGN grows 1 km past France and lies above IGMI, taking
// the slivers between the two outlines. Not in packs until IGN's terms for tiles kept on a device are read (decision I).
import type { MapSource } from '../types';
import { FRANCE } from './outline';

/** A layer of IGN's open WMTS. */
const wmts = (layer: string, format = 'image/png') =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=${format}`;

export class Ign implements MapSource {
  readonly id = 'ign';
  readonly name = 'IGN';
  readonly provider = { name: "IGN (Institut national de l'information géographique)", url: 'https://www.ign.fr' };
  readonly attribution = '© IGN, Plan IGN (Etalab 2.0)';
  readonly terms = {
    licence: { name: 'Licence Ouverte (Etalab 2.0)', url: 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/' },
    source: 'https://cartes.gouv.fr/cgu',
    packable: false,
    note: "Tiles kept on a device: the Géoplateforme's terms not read yet",
  };
  readonly outline = FRANCE;
  readonly growKm = 1;
  readonly hillshade = true;
  readonly variants: MapSource['variants'] = {
    topo: {
      tiles: { url: wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'), tileSize: 256, maxzoom: 19 },
      over: [
        {
          id: 'contours',
          name: 'Contour lines',
          tiles: { url: wmts('ELEVATION.CONTOUR.LINE'), tileSize: 256, minzoom: 13, maxzoom: 18 },
          attribution: '© IGN (Etalab 2.0)',
          inAuto: true,
        },
      ],
      note: "France's general map from IGN, with its contour lines",
    },
    // IGN's aerial photos (BD ORTHO). Past France, IGN serves coarser satellite images: kept to France, over Esri's.
    satellite: {
      tiles: { url: wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), tileSize: 256, maxzoom: 19 },
      attribution: 'Imagery: © IGN, BD ORTHO (Etalab 2.0)',
      note: "France's aerial photos",
    },
  };
  readonly note = "France's general map from IGN";
}
