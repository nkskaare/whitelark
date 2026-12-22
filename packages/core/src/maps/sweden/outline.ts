import { naturalEarth } from '../outline';

/** Sweden: its map (Lantmäteriet) and a country for the sources (SMHI). */
export const SWEDEN = naturalEarth({ id: 'se', name: 'Sweden', naturalEarth: ['SWE'], tolerance: 0.015 });

/**
 * Sweden as far as our own drawing of it goes (lantmateriet.ts). The border is Lantmäteriet's, from our tiles
 * (pipeline/packs, `border.py`; scripts/outlines.ts).
 */
export const SWEDEN_DRAWN = naturalEarth({
  id: 'se-lm',
  name: 'Sweden',
  naturalEarth: ['SE-LM'],
  tolerance: 0.005,
  fromMapData: true,
});
