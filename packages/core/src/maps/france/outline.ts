import { naturalEarth } from '../outline';

/** Mainland France and Corsica, with Monaco; not France's overseas parts. */
export const FRANCE = naturalEarth({
  id: 'fr',
  name: 'France',
  naturalEarth: ['FRA', 'MCO'],
  tolerance: 0.005,
  keep: [-6, 41, 10, 52],
});

/**
 * The French Alps, as far as our own drawing of France goes (ign-data.ts): the departments 04, 05, 06, 26, 38, 73 and
 * 74. Their border by IGN, from our tiles (pipeline/packs, `build_ign_map.py --border`; scripts/outlines.ts).
 */
export const FRENCH_ALPS = naturalEarth({
  id: 'fr-alps',
  name: 'The French Alps',
  naturalEarth: ['FR-ALPS'],
  tolerance: 0.005,
});
