import { naturalEarth } from '../outline';

/** Mainland France and Corsica, with Monaco (Plan IGN draws it); not France's overseas parts. */
export const FRANCE = naturalEarth({
  id: 'fr',
  name: 'France',
  naturalEarth: ['FRA', 'MCO'],
  tolerance: 0.005,
  keep: [-6, 41, 10, 52],
});
