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
 * France as far as our own drawing of it goes (ign-data.ts): the mainland and Corsica, without Monaco. The border is
 * IGN's, from our tiles (pipeline/packs, `build_ign_map.py --border`; scripts/outlines.ts).
 */
export const FRANCE_DRAWN = naturalEarth({
  id: 'fr-ign',
  name: 'France',
  naturalEarth: ['FR-IGN'],
  tolerance: 0.005,
  fromMapData: true,
});
