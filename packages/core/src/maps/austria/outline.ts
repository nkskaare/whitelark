import { naturalEarth } from '../outline';

/** Austria. Fine (0.005°): at 0.015° the outline cut 3 km off Austria at Feldkirch. */
export const AUSTRIA = naturalEarth({ id: 'at', name: 'Austria', naturalEarth: ['AUT'], tolerance: 0.005 });
