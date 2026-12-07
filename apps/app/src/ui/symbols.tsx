// Symbol registry: one icon per concept, used by the layer buttons, the legend and anywhere else.
// Swap icons here (or per theme later) and every place follows.
import type { IconType } from 'react-icons';
import {
  TbAlertTriangle, TbAngle, TbCloud, TbCloudRain, TbCube3dSphere, TbDropletHalf2, TbEye, TbNavigation, TbPolygon,
  TbRuler2, TbSnowflake, TbTemperature, TbTemperatureMinus, TbWind, TbWindsock,
} from 'react-icons/tb';
import type { FieldLayerId } from '@snowy/core';

export type OverlayId = 'slope' | 'danger' | 'arrows' | 'observations' | 'regions' | 'terrain3d';

export type Symbol = { icon: IconType; label: string };

export const FIELD_SYMBOLS: Record<FieldLayerId, Symbol> = {
  wind: { icon: TbWind, label: 'Wind' },
  gust: { icon: TbWindsock, label: 'Gusts' },
  temperature: { icon: TbTemperature, label: 'Temperature' },
  snow: { icon: TbSnowflake, label: 'New snow' },
  rain: { icon: TbCloudRain, label: 'Rain' },
  snowDepth: { icon: TbRuler2, label: 'Snow depth' },
  wetness: { icon: TbDropletHalf2, label: 'Wet snow' },
  cloud: { icon: TbCloud, label: 'Cloud cover' },
  freezingLevel: { icon: TbTemperatureMinus, label: 'Freezing level' },
};

export const OVERLAY_SYMBOLS: Record<OverlayId, Symbol> = {
  slope: { icon: TbAngle, label: 'Slope angle' },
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
