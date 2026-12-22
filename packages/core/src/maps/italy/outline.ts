import { naturalEarth } from '../outline';

/** Italy with Sicily and Sardinia, San Marino and the Vatican. */
export const ITALY = naturalEarth({ id: 'it', name: 'Italy', naturalEarth: ['ITA', 'SMR', 'VAT'], tolerance: 0.005 });

/**
 * Italy as far as our own drawing of it goes (igmi-data.ts): with San Marino, which our tiles hold too. The border is IGMI's, from our tiles
 * (pipeline/packs, `border.py`; scripts/outlines.ts).
 */
export const ITALY_DRAWN = naturalEarth({
  id: 'it-igmi',
  name: 'Italy',
  naturalEarth: ['IT-IGMI'],
  tolerance: 0.005,
  fromMapData: true,
});
