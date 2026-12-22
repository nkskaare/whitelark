// The agencies' own LiDAR terrain, asked for straight from their height services (docs/PLAN-lidar.md). To try and
// compare, not for everyone: Mapterhorn already has the same surveys, ready as tiles, at a fifth to a tenth of the bytes.
import { FRANCE } from '../maps/france/outline';
import { NORWAY } from '../maps/norway/outline';
import type { TerrainSource } from './types';

/** Kartverket's national height model (NHM), 1 m, from laser scanning. */
export const KARTVERKET_LIDAR: TerrainSource = {
  id: 'kartverket-lidar',
  name: 'Kartverket NHM, 1 m',
  provider: { name: 'Kartverket', url: 'https://hoydedata.no' },
  attribution: 'Terrain: © Kartverket (NHM DTM 1 m)',
  terms: {
    licence: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    source: 'https://hoydedata.no',
    packable: false,
    note: 'An image service that works each tile out when asked: for trying, not for many users or packs',
  },
  tiles: {
    url:
      'https://hoydedata.no/arcgis/rest/services/NHM_DTM_25833/ImageServer/exportImage?f=image&format=bsq&pixelType=F32' +
      '&noData=-9999&interpolation=RSP_BilinearInterpolation&bboxSR=3857&imageSR=3857&bbox={bbox}&size=512,512',
    heights: 'float32',
    tileSize: 512,
    minzoom: 11,
    maxzoom: 16,
  },
  area: { outlines: [NORWAY], fadeKm: { from: 0, to: 1 } },
};

/** IGN's LiDAR HD terrain model, 0.5 m. Not flown everywhere: where it has holes, the next source stands in. */
export const IGN_LIDAR: TerrainSource = {
  id: 'ign-lidar',
  name: 'IGN LiDAR HD, 0.5 m',
  provider: { name: 'IGN', url: 'https://geoservices.ign.fr/lidarhd' },
  attribution: 'Terrain: © IGN (LiDAR HD)',
  terms: {
    licence: {
      name: 'Licence Ouverte (Etalab 2.0)',
      url: 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/',
    },
    source: 'https://www.data.gouv.fr/datasets/mnt-lidar-hd',
    packable: false,
    note: 'A map service that works each tile out when asked: for trying, not for many users or packs',
  },
  tiles: {
    url:
      'https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&CRS=EPSG:3857' +
      '&LAYERS=IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.WGS84G&FORMAT=image/x-bil;bits=32' +
      '&BBOX={bbox}&WIDTH=512&HEIGHT=512',
    heights: 'float32',
    tileSize: 512,
    minzoom: 11,
    maxzoom: 16,
  },
  area: { outlines: [FRANCE], fadeKm: { from: 0, to: 1 } },
};
