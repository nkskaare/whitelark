// What each layer shows, in a sentence or two: for the full legend in the settings. Kept next to the symbols so a new
// layer gets its explanation in the same place.
import { phaseEstimator, type ScaleId } from '@whitelark/core';
import type { OverlayId, WeatherLayerId } from './symbols';

export type LayerInfo = { text: string; scale?: ScaleId };

export const WEATHER_INFO: Record<WeatherLayerId, LayerInfo> = {
  wind: { scale: 'wind', text: 'Mean wind 10 m above the ground, m/s. In the past: the day’s strongest.' },
  gust: {
    scale: 'wind',
    text: 'The strongest gusts in the hour. Gusts move snow and knock you off balance on ridges. Same colours as wind.',
  },
  temperature: {
    scale: 'temperature',
    text: 'Air temperature 2 m above the model’s ground, °C. The model smooths the mountains, so summits are often colder than shown.',
  },
  precip: {
    scale: 'snowRate',
    text: 'Precipitation in the hour before the time shown (forecast only): snow in blues, cm/h, and rain in greens, mm/h; where both fall, the larger in water shows. Further out the model gives 3-hour totals, shown per hour. Whether it falls as rain or snow is the model’s own call at its ground height (MET Nordic: split at 0 °C air temperature), so high terrain may get snow where the map shows rain. Before the forecast starts: radar, for the last 2 hours.',
  },
  precipTerrain: {
    scale: 'snowRate',
    text: `All precipitation in the hour before the time shown, split into snow (blues, cm/h) and rain (greens, mm/h) on the real terrain instead of at the model’s ground height; the dark line is the snow line where something falls. ${phaseEstimator().note}`,
  },
  snow: {
    scale: 'snow',
    text: 'New snow summed over the chosen window, cm: past (the hours before the time) or coming (the hours after it). The bracket by the time arrow marks the window.',
  },
  rain: {
    scale: 'rain',
    text: 'Rain summed over the chosen window, past or coming, mm. Rain on snow weakens it quickly.',
  },
  snowDepth: {
    scale: 'snowDepth',
    text: 'All the snow on the ground, a daily value from the snow model (seNorge in Norway, SNOWGRID in Austria), cm.',
  },
  wetness: {
    scale: 'wetness',
    text: 'Liquid water in the snow, %, daily from the snow model. Wet snow: wet-snow avalanches and heavy going.',
  },
  cloud: { scale: 'cloud', text: 'Total cloud cover, %.' },
  freezingLevel: {
    scale: 'freezingLevel',
    text: 'The height where the air is 0 °C, drawn on the terrain: terrain above it is shaded, and the line is where the terrain crosses it.',
  },
  cloudBase: {
    scale: 'cloudBase',
    text: 'The lowest cloud layer, from cloud cover on pressure levels (base and top where it crosses 50 %). Terrain inside it is shaded grey (whiteout); peaks above a sea of fog stay clear. An estimate: the levels are 500–1500 m apart.',
  },
  uv: {
    scale: 'uv',
    text: 'The day’s highest UV index from the weather model (NOAA GFS, about 25 km), the same all day, in WHO’s bands: low under 3, moderate 3–5, high 6–7, very high 8–10, extreme 11+. At the model’s ground and without snow: on snow and high up the real dose is higher (snow reflects up to about 80 %, and UV rises about 10 % per 1000 m).',
  },
  radar: {
    text: 'Precipitation seen by radar (RainViewer composite): the last 2 hours in 10-minute frames, online only. Its own colours: the tiles can’t be recoloured.',
  },
  sun: {
    scale: 'sun',
    text: 'Sun or shade on the terrain at the time shown, in four kinds: night (dark: the sun more than 6° below the horizon); slopes facing away from the sun (blue, darkest facing straight away; in twilight every slope is this shade, lighter towards sunrise); slopes that face the sun but lie in a ridge’s shadow (violet, strongest where the sun would otherwise hit squarely); and direct sun (pale to amber by how squarely it hits). Cloud cover is the second dimension: the thicker it is, the more every kind fades towards the same pale flat light, as sun and shade look alike under overcast.',
  },
};

export const FEATURE_INFO: Partial<Record<OverlayId, LayerInfo>> = {
  slope: {
    scale: 'slope',
    text: 'Slope angle from the elevation model (~10 m). Most slab avalanches release on 30–45°.',
  },
  aspect: {
    scale: 'aspect',
    text: 'The way a slope faces, in 8 sectors; slopes under 10° are left out. Avalanche problems are given by aspect.',
  },
  danger: {
    scale: 'danger',
    text: 'The day’s danger level, drawn only on slopes of 30° or more that match a problem’s aspects and elevations in the regional forecast (Varsom).',
  },
  observations: { text: 'Field observations from the last 7 days (regObs). Click one for the details.' },
  stations: {
    text: 'Weather stations from MET Norway (Frost, which also carries many of NVE’s and Statens vegvesen’s), NVE’s snow stations and Statens vegvesen’s road weather stations: what was measured, hour by hour. Each dot shows what the weather layer shows, in its colours: wind with an arrow where it blows, temperature, precipitation in the last hour, snow depth. In the past: the value in that hour (14 days kept); from now on: the latest value, hollow when it is over 3 hours old or the slider is in the future. Grey: the station doesn’t measure it. Click one for its card and graphs.',
  },
  routes: {
    text: 'Routes from open route databases, and those other users share, in a colour per activity. Pick the activities under Routes in the menu. A thick line has a name and a grade; a thin one is drawn without more information. Of the routes users share, those with the most hearts show, the stronger the more they have. Click a route for its card, and to open it as a route of your own. It is a line on a map: conditions decide whether it can be done today.',
  },
  regions: { text: 'Avalanche forecast regions, outlined and tinted by the day’s danger level.' },
};

/** Scales a layer uses, with the other layers that share it (an edit changes them all). */
export const SCALE_USERS: Partial<Record<ScaleId, string[]>> = { wind: ['Wind', 'Gusts'] };
