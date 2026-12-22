import { naturalEarth } from '../outline';

/**
 * Austria, by BEV's own border (scripts/outlines.ts says how it is made), to about 50 m: BEV's map is cut at it and lies
 * over the neighbours' there (`ownReliefFrom` in mapStack.ts). Natural Earth's is off by up to 3 km.
 */
export const AUSTRIA = naturalEarth({
  id: 'at',
  name: 'Austria',
  naturalEarth: ['AUT'],
  tolerance: 0.0005,
  fromMapData: true,
});
