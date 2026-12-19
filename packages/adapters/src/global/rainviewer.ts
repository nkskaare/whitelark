// Adapter: RainViewer → RadarSource. Composite precipitation radar, the last 2 hours in 10-minute frames, as map
// tiles. The free tiles come in one colour scheme and only to zoom 7 (the map stretches them beyond that).
import type { RadarFrame, RadarSource } from '@whitelark/core';
import { getJson } from '../common/http';

type Maps = {
  host: string;
  radar: { past: { time: number; path: string }[]; nowcast: { time: number; path: string }[] };
};

export class RainViewerAdapter implements RadarSource {
  readonly id = 'rainviewer';
  constructor(private base = 'https://api.rainviewer.com/public/weather-maps.json') {}

  async frames(): Promise<RadarFrame[]> {
    const m = await getJson<Maps>(this.base);
    return [...m.radar.past, ...m.radar.nowcast].map((f) => ({
      time: f.time * 1000,
      // 256 px tiles, scheme and options as the API serves them; smoothing on, snow shown.
      tiles: `${m.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`,
      maxZoom: 7,
      attribution: 'Radar © RainViewer',
    }));
  }
}
