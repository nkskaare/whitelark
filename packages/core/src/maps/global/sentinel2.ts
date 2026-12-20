// EOX's Sentinel-2 cloudless mosaic of 2024: 10 m, a summer picture of the whole world, from Copernicus data.
import type { MapSource } from '../types';

export class Sentinel2 implements MapSource {
  readonly id = 's2-cloudless';
  readonly name = 'Sentinel-2';
  readonly provider = { name: 'EOX', url: 'https://s2maps.eu' };
  readonly attribution = 'Sentinel-2 cloudless 2024 © EOX (Copernicus data)';
  readonly terms = {
    licence: { name: 'CC BY-NC-SA 4.0', url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/' },
    source: 'https://s2maps.eu',
    packable: true,
    note: "To check: EOX gives the 2016 mosaic under CC BY 4.0 and the later ones under CC BY-NC-SA 4.0 (noncommercial). Whitelark is free, but a noncommercial licence may not fit AGENTS.md's 'free data' rule",
  };
  readonly hillshade = false;
  readonly variants: MapSource['variants'] = {
    satellite: {
      tiles: {
        url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg',
        tileSize: 256,
        maxzoom: 14,
      },
    },
  };
  readonly note = '10 m, summer mosaic: good overview, blurry close up';
}
