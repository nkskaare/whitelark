import { naturalEarth } from '../outline';

/** Switzerland with Liechtenstein: its sources (SLF, MeteoSwiss, swisstopo) cover it, and swisstopo draws it. */
export const SWITZERLAND = naturalEarth({
  id: 'ch',
  name: 'Switzerland',
  naturalEarth: ['CHE', 'LIE'],
  tolerance: 0.005,
});

/**
 * Switzerland with Liechtenstein as far as swisstopo's aerial photos go (swisstopo-ortho.ts): swisstopo's own border
 * (swissBOUNDARIES3D; scripts/outlines.ts), to about 100 m. Natural Earth's is off by over 1 km in places.
 */
export const SWITZERLAND_EXACT = naturalEarth({
  id: 'ch-swisstopo',
  name: 'Switzerland',
  naturalEarth: ['CH-SWISSTOPO', 'LI-SWISSTOPO'],
  tolerance: 0.001,
  fromMapData: true,
});
