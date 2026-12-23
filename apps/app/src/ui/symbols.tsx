// Layer registry and symbols: one icon per concept, used by the layer buttons, the legend and anywhere else.
// Layers come in two groups:
//   weather layers: change with the time slider (forecast fields, cloud base, radar, sun). One at a time, plus wind
//                   direction on top. In the side panel, with the forecast model.
//   map features:   the terrain and the season's state (slope, aspect, avalanche danger, observations, regions).
//                   Any number at once. In the map-layers menu, with the base map.
import type { IconType } from 'react-icons';
import {
  TbAlertTriangle,
  TbAngle,
  TbBuildingBroadcastTower,
  TbCloud,
  TbCloudSnow,
  TbDroplets,
  TbMountain,
  TbCloudFog,
  TbCloudRain,
  TbCompass,
  TbCube3dSphere,
  TbDropletHalf2,
  TbEye,
  TbFilter,
  TbNavigation,
  TbPolygon,
  TbRadar2,
  TbRoute2,
  TbRuler2,
  TbSnowflake,
  TbSun,
  TbTemperature,
  TbTemperatureMinus,
  TbUvIndex,
  TbWind,
  TbWindsock,
} from 'react-icons/tb';
import type { FieldLayerId } from '@whitelark/core';

export type OverlayId =
  | 'slope'
  | 'aspect'
  | 'danger'
  | 'filter'
  | 'arrows'
  | 'observations'
  | 'stations'
  | 'regions'
  | 'routes'
  | 'terrain3d';

/** Weather layers: the gridded forecast fields, plus layers drawn by the map itself (radar tiles, sun on terrain). */
export type WeatherLayerId = FieldLayerId | 'radar' | 'sun';
export const isGridField = (id: WeatherLayerId): id is FieldLayerId => id !== 'radar' && id !== 'sun';

/** Map features, in menu order. */
export const MAP_FEATURES: OverlayId[] = [
  'slope',
  'aspect',
  'danger',
  'filter',
  'observations',
  'stations',
  'regions',
  'routes',
];
/** Map features that are avalanche insight: hidden, wherever they appear, when it is off. */
export const AVALANCHE_FEATURES: OverlayId[] = ['danger', 'observations', 'regions'];
export const isAvalancheFeature = (id: string) => (AVALANCHE_FEATURES as string[]).includes(id);

export type Symbol = { icon: IconType; label: string };

/** Weather layers, in picker order. */
export const FIELD_SYMBOLS: Record<WeatherLayerId, Symbol> = {
  wind: { icon: TbWind, label: 'Wind' },
  gust: { icon: TbWindsock, label: 'Gusts' },
  temperature: { icon: TbTemperature, label: 'Temperature' },
  precip: { icon: TbCloudSnow, label: 'Precipitation per hour: snow and rain, as the model splits them' },
  precipTerrain: { icon: TbMountain, label: 'Precipitation per hour: snow or rain on the real terrain (estimated)' },
  snow: { icon: TbSnowflake, label: 'New snow' },
  rain: { icon: TbDroplets, label: 'Rain' },
  snowDepth: { icon: TbRuler2, label: 'Snow depth' },
  wetness: { icon: TbDropletHalf2, label: 'Wet snow' },
  cloud: { icon: TbCloud, label: 'Cloud cover' },
  freezingLevel: { icon: TbTemperatureMinus, label: 'Freezing level' },
  cloudBase: { icon: TbCloudFog, label: 'Cloud base: terrain in cloud' },
  uv: { icon: TbUvIndex, label: 'UV index' },
  radar: { icon: TbRadar2, label: 'Weather radar (last 2 hours)' },
  sun: { icon: TbSun, label: 'Sun exposure: sun or shade on the terrain' },
};

/**
 * The weather buttons: one per kind of weather, each with options (the layers). One layer at a time; a button
 * remembers the option picked last. `short` is the option's chip text under the buttons.
 */
export type WeatherGroupId = 'wind' | 'temperature' | 'precip' | 'snow' | 'cloud' | 'sun';
export type WeatherGroup = {
  id: WeatherGroupId;
  icon: IconType;
  label: string;
  options: { id: WeatherLayerId; short: string }[];
};
export const WEATHER_GROUPS: WeatherGroup[] = [
  {
    id: 'wind',
    icon: TbWind,
    label: 'Wind',
    options: [
      { id: 'wind', short: 'speed' },
      { id: 'gust', short: 'gusts' },
    ],
  },
  {
    id: 'temperature',
    icon: TbTemperature,
    label: 'Temperature',
    options: [
      { id: 'temperature', short: 'air' },
      { id: 'freezingLevel', short: 'freezing level' },
    ],
  },
  {
    id: 'precip',
    icon: TbCloudRain,
    label: 'Precipitation',
    options: [
      { id: 'precip', short: 'per hour' },
      { id: 'precipTerrain', short: 'on terrain' },
      { id: 'rain', short: 'rain Σ' },
      { id: 'radar', short: 'radar' },
    ],
  },
  {
    id: 'snow',
    icon: TbSnowflake,
    label: 'Snow',
    options: [
      { id: 'snow', short: 'new snow Σ' },
      { id: 'snowDepth', short: 'depth' },
      { id: 'wetness', short: 'wet snow' },
    ],
  },
  {
    id: 'cloud',
    icon: TbCloud,
    label: 'Cloud',
    options: [
      { id: 'cloud', short: 'cover' },
      { id: 'cloudBase', short: 'terrain in cloud' },
    ],
  },
  {
    id: 'sun',
    icon: TbSun,
    label: 'Sun or shade on the terrain',
    options: [
      { id: 'sun', short: 'sun' },
      { id: 'uv', short: 'UV' },
    ],
  },
];
export const layerGroup = (id: WeatherLayerId | null | undefined) =>
  id ? WEATHER_GROUPS.find((g) => g.options.some((o) => o.id === id)) : undefined;

export const OVERLAY_SYMBOLS: Record<OverlayId, Symbol> = {
  slope: { icon: TbAngle, label: 'Slope angle' },
  aspect: { icon: TbCompass, label: 'Aspect: the way slopes face' },
  danger: { icon: TbAlertTriangle, label: 'Avalanche danger on matching slopes' },
  filter: { icon: TbFilter, label: 'Terrain filter: slopes by your own steepness, aspect and height (E)' },
  arrows: { icon: TbNavigation, label: 'Wind direction' },
  observations: { icon: TbEye, label: 'Observations' },
  stations: { icon: TbBuildingBroadcastTower, label: 'Weather stations: what was measured' },
  regions: { icon: TbPolygon, label: 'Forecast regions' },
  routes: { icon: TbRoute2, label: 'Ready-made routes: skiing, snowshoeing, hiking, cycling' },
  terrain3d: { icon: TbCube3dSphere, label: '3D terrain' },
};

/** Observation kinds: map colour + legend label. Colours stay few and distinct. */
export const OBSERVATION_KINDS: { kind: string; color: string; label: string }[] = [
  { kind: 'avalanche', color: '#d22', label: 'Avalanche' },
  { kind: 'danger-sign', color: '#f80', label: 'Danger sign' },
  { kind: 'snow-profile', color: '#36c', label: 'Snow profile' },
  { kind: 'incident', color: '#000', label: 'Incident' },
  { kind: 'other', color: '#777', label: 'Other' },
];
