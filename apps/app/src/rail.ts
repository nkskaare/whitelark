// Which layer buttons stay on the side panel's rail (visible even when the panel is folded away). The user's choice.
import type { OverlayId, WeatherLayerId } from './ui/symbols';

export type RailItem = `field:${WeatherLayerId}` | `overlay:${OverlayId}`;

export const DEFAULT_RAIL: RailItem[] = [
  'field:wind',
  'field:temperature',
  'field:snow',
  'field:freezingLevel',
  'overlay:slope',
  'overlay:danger',
  'overlay:arrows',
];

const KEY = 'whitelark.rail';
export const loadRail = (): RailItem[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return Array.isArray(v) ? v : DEFAULT_RAIL;
  } catch {
    return DEFAULT_RAIL;
  }
};
export const saveRail = (r: RailItem[]) => localStorage.setItem(KEY, JSON.stringify(r));
