// What each layer shows, in a short sentence or two, for the full legend in the settings; the details are in the app's
// README. Kept next to the symbols so a new layer gets its explanation in the same place.
import type { ScaleId } from '@whitelark/core';
import type { OverlayId, WeatherLayerId } from './symbols';

export type LayerInfo = { text: string; scale?: ScaleId };

export const WEATHER_INFO: Record<WeatherLayerId, LayerInfo> = {
  wind: { scale: 'wind', text: 'Mean wind 10 m above the ground, m/s. In the past: the day’s strongest.' },
  gust: {
    scale: 'wind',
    text: 'The strongest gusts in the hour, m/s. Same colours as wind.',
  },
  temperature: {
    scale: 'temperature',
    text: 'Air temperature 2 m above the ground, °C. Summits are often colder than shown.',
  },
  precip: {
    scale: 'snowRate',
    text: 'Snow (blues, cm/h) and rain (greens, mm/h) in the hour before the time shown. High up it may snow where the map shows rain.',
  },
  precipTerrain: {
    scale: 'snowRate',
    text: 'Snow and rain split by the height of the real terrain. The dark line is the snow line. An estimate.',
  },
  snow: {
    scale: 'snow',
    text: 'New snow over the hours you choose, before or after the time shown, cm.',
  },
  rain: {
    scale: 'rain',
    text: 'Rain over the hours you choose, before or after the time shown, mm. Rain on snow weakens it quickly.',
  },
  snowDepth: {
    scale: 'snowDepth',
    text: 'All the snow on the ground, cm, day by day.',
  },
  wetness: {
    scale: 'wetness',
    text: 'Liquid water in the snow, %, day by day. Wet snow can mean wet-snow avalanches.',
  },
  cloud: { scale: 'cloud', text: 'Total cloud cover, %.' },
  freezingLevel: {
    scale: 'freezingLevel',
    text: 'Terrain above the height where the air is 0 °C is shaded. The line is where they meet.',
  },
  cloudBase: {
    scale: 'cloudBase',
    text: 'Terrain inside the lowest cloud layer is shaded grey: expect whiteout. An estimate.',
  },
  uv: {
    scale: 'uv',
    text: 'The day’s highest UV index. The real dose is higher on snow and high up.',
  },
  radar: {
    text: 'Precipitation seen by radar in the last 2 hours. Online only.',
  },
  sun: {
    scale: 'sun',
    text: 'Direct sun (amber), shade on slopes facing away (blue), a ridge’s shadow (violet) and night (dark). Clouds make it paler.',
  },
};

export const FEATURE_INFO: Partial<Record<OverlayId, LayerInfo>> = {
  slope: {
    scale: 'slope',
    text: 'How steep the terrain is. Most slab avalanches release on 30–45°.',
  },
  aspect: {
    scale: 'aspect',
    text: 'The way a slope faces. Avalanche problems are given by aspect.',
  },
  danger: {
    scale: 'danger',
    text: 'The day’s danger level, on slopes of 30° or more that match the regional forecast’s avalanche problems.',
  },
  observations: { text: 'Field observations from the last 7 days. Tap one for the details.' },
  stations: {
    text: 'What weather stations measured, in the weather layer’s colours. Hollow: an older value. Grey: not measured there. Tap one for its graphs.',
  },
  routes: {
    text: 'Routes from open databases and other users, in a colour per activity. A thin line has no name, or few hearts. Conditions decide whether a route can be done today.',
  },
  regions: { text: 'Avalanche forecast regions, outlined and tinted by the day’s danger level.' },
};

/** Scales a layer uses, with the other layers that share it (an edit changes them all). */
export const SCALE_USERS: Partial<Record<ScaleId, string[]>> = { wind: ['Wind', 'Gusts'] };
