import { naturalEarth } from '../outline';

/**
 * Norway with Svalbard and Jan Mayen. Natural Earth's Norway also has Bouvet Island, at 54° S: left out, or every box
 * made from the outline would reach the South Atlantic.
 */
export const NORWAY = naturalEarth({
  id: 'no',
  name: 'Norway',
  naturalEarth: ['NOR'],
  tolerance: 0.015,
  keep: [-10, 57, 35, 82],
});

/**
 * Norway as far as our own drawing of it goes (kartverket-data.ts), with its sea and without Svalbard and Jan Mayen. The
 * border is Kartverket's, from our tiles (pipeline/packs, `border.py`; scripts/outlines.ts).
 */
export const NORWAY_DRAWN = naturalEarth({
  id: 'no-kv',
  name: 'Norway',
  naturalEarth: ['NO-KV'],
  tolerance: 0.005,
  fromMapData: true,
});
