// Esri's World Imagery: high resolution everywhere, under the national imagery in Auto. Free for development only, so
// not packed.
import type { MapSource } from '../types';

export class EsriImagery implements MapSource {
  readonly id = 'esri-imagery';
  readonly name = 'Esri';
  readonly provider = { name: 'Esri', url: 'https://www.esri.com' };
  readonly attribution = 'Imagery © Esri, Maxar, Earthstar Geographics';
  readonly terms = {
    licence: { name: 'Esri terms of use' },
    source: 'https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9',
    packable: false,
    note: 'Free for development only',
  };
  readonly baseFor: MapSource['baseFor'] = ['satellite'];
  readonly hillshade = false;
  readonly variants: MapSource['variants'] = {
    satellite: {
      name: 'Esri imagery',
      tiles: {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        tileSize: 256,
        maxzoom: 19,
      },
    },
  };
  readonly note = 'High resolution; free for development only';
}
