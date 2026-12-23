// What each activity looks like and is called: the menu's switches, the lines on the map, the route cards.
import type { Activity } from '@whitelark/core';
import type { IconType } from 'react-icons';
import {
  TbBike,
  TbKayak,
  TbMountain,
  TbRoute2,
  TbRun,
  TbShoe,
  TbSkiJumping,
  TbSnowflake,
  TbTrekking,
} from 'react-icons/tb';

export type ActivitySymbol = {
  icon: IconType;
  /** One route: "Ski tour". */
  name: string;
  /** Several, on its switch: "Ski tours". */
  plural: string;
  /** Its line on the map. */
  color: string;
  /** Dashes, in line widths: told apart without the colour. */
  dash?: [number, number];
};

export const ACTIVITY_SYMBOLS: Record<Activity, ActivitySymbol> = {
  'ski-tour': { icon: TbSkiJumping, name: 'Ski tour', plural: 'Ski tours', color: '#0b57d0' },
  'ski-track': { icon: TbSnowflake, name: 'Ski track', plural: 'Ski tracks', color: '#8a2be2', dash: [4, 1] },
  snowshoe: { icon: TbShoe, name: 'Snowshoe route', plural: 'Snowshoeing', color: '#0a7d3c', dash: [2, 1] },
  hike: { icon: TbTrekking, name: 'Hike', plural: 'Hiking', color: '#c2185b' },
  run: { icon: TbRun, name: 'Run', plural: 'Running', color: '#c2185b', dash: [2, 1] },
  bike: { icon: TbBike, name: 'Bike ride', plural: 'Cycling', color: '#a04000' },
  mtb: { icon: TbBike, name: 'Mountain bike ride', plural: 'Mountain biking', color: '#a04000', dash: [3, 1] },
  paddle: { icon: TbKayak, name: 'Paddle', plural: 'Paddling', color: '#00707a' },
  climb: { icon: TbMountain, name: 'Climb', plural: 'Climbing', color: '#000' },
  other: { icon: TbRoute2, name: 'Route', plural: 'Other routes', color: '#444' },
};
