// Layer registry and symbols: one icon per concept, used by the layer buttons, the legend and anywhere else.
// Layers come in two groups:
//   weather layers: change with the time slider (forecast fields, cloud base, radar, sun). One at a time, plus wind
//                   direction on top. In the side panel, with the forecast model.
//   map features:   the terrain and the season's state (slope, aspect, avalanche danger, observations, regions).
//                   Any number at once. In the map-layers menu, with the base map.
import type { IconType } from 'react-icons';
import {
  TbAlertTriangle, TbAngle, TbCloud, TbCloudFog, TbCloudRain, TbCompass, TbCube3dSphere, TbDropletHalf2, TbEye, TbNavigation,
  TbPolygon, TbRadar2, TbRuler2, TbSnowflake, TbSun, TbTemperature, TbTemperatureMinus, TbWind, TbWindsock,
} from 'react-icons/tb';
import type { FieldLayerId } from '@snowy/core';

export type OverlayId = 'slope' | 'aspect' | 'danger' | 'arrows' | 'observations' | 'regions' | 'terrain3d';

/** Weather layers: the gridded forecast fields, plus layers drawn by the map itself (radar tiles, sun on terrain). */
export type WeatherLayerId = FieldLayerId | 'radar' | 'sun';
export const isGridField = (id: WeatherLayerId): id is FieldLayerId => id !== 'radar' && id !== 'sun';

/** Map features, in menu order. */
export const MAP_FEATURES: OverlayId[] = ['slope', 'aspect', 'danger', 'observations', 'regions'];
/** Map features that are avalanche insight: hidden, wherever they appear, when it is off. */
export const AVALANCHE_FEATURES: OverlayId[] = ['danger', 'observations', 'regions'];
export const isAvalancheFeature = (id: string) => (AVALANCHE_FEATURES as string[]).includes(id);

export type Symbol = { icon: IconType; label: string };

/** Weather layers, in picker order. */
export const FIELD_SYMBOLS: Record<WeatherLayerId, Symbol> = {
  wind: { icon: TbWind, label: 'Wind' },
  gust: { icon: TbWindsock, label: 'Gusts' },
  temperature: { icon: TbTemperature, label: 'Temperature' },
  snow: { icon: TbSnowflake, label: 'New snow' },
  rain: { icon: TbCloudRain, label: 'Rain' },
  snowDepth: { icon: TbRuler2, label: 'Snow depth' },
  wetness: { icon: TbDropletHalf2, label: 'Wet snow' },
  cloud: { icon: TbCloud, label: 'Cloud cover' },
  freezingLevel: { icon: TbTemperatureMinus, label: 'Freezing level' },
  cloudBase: { icon: TbCloudFog, label: 'Cloud base: terrain in cloud' },
  radar: { icon: TbRadar2, label: 'Weather radar (last 2 hours)' },
  sun: { icon: TbSun, label: 'Sun exposure: sun or shade on the terrain' },
};

export const OVERLAY_SYMBOLS: Record<OverlayId, Symbol> = {
  slope: { icon: TbAngle, label: 'Slope angle' },
  aspect: { icon: TbCompass, label: 'Aspect: the way slopes face' },
  danger: { icon: TbAlertTriangle, label: 'Avalanche danger on matching slopes' },
  arrows: { icon: TbNavigation, label: 'Wind direction' },
  observations: { icon: TbEye, label: 'Observations' },
  regions: { icon: TbPolygon, label: 'Forecast regions' },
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
