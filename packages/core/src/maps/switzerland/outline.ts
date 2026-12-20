import { naturalEarth } from '../outline';

/** Switzerland with Liechtenstein: its sources (SLF, MeteoSwiss, swisstopo) cover it, and swisstopo draws it. */
export const SWITZERLAND = naturalEarth({
  id: 'ch',
  name: 'Switzerland',
  naturalEarth: ['CHE', 'LIE'],
  tolerance: 0.005,
});
