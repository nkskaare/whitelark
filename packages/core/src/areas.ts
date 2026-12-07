import type { Area } from './domain';

/** POC area: Jotunheimen down to Hemsedal. */
export const AREAS: Area[] = [
  {
    id: 'jotunheimen-hemsedal',
    name: 'Jotunheimen – Hemsedal',
    bbox: { south: 60.65, west: 7.6, north: 61.85, east: 9.3 },
    center: { lat: 61.5, lon: 8.4 },
  },
];
