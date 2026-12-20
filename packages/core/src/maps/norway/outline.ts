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
