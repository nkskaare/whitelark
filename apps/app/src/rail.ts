// Which layer buttons stay on the side panel's rail (visible even when the panel is folded away). The user's choice.
import { items } from './store';
import { trackedSetting } from './store/tracked';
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

const saved = trackedSetting<RailItem[]>(items, 'rail', (v) => (Array.isArray(v) ? v : DEFAULT_RAIL));
export const loadRail = saved.load;
export const saveRail = saved.save;
export const onRailElsewhere = saved.onElsewhere;
