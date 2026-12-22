// The signs on the maps we draw ourselves, by the `kind` the tiles give a place (topo.ts): what each means, its colour
// and its shape in a square of 18. The map (patterns.ts) and its explanation (ui/MapSigns.tsx) both draw them from here.

export interface Sign {
  label: string;
  color: string;
  /** Filled by the even-odd rule. */
  path: string;
}

const BLACK = '#1f1d1b',
  BLUE = '#2f76a6',
  RED = '#c0342b';
const CROSS = 'M8 2 H10 V6 H14 V8 H10 V16 H8 V8 H4 V6 H8 Z';

export const SIGNS: Record<string, Sign> = {
  hut: { label: 'Mountain hut', color: BLACK, path: 'M9 2 L16 8 H14 V15 H4 V8 H2 Z' },
  shelter: { label: 'Shelter', color: BLACK, path: 'M3 15 V8 L15 3 V15 H13 V8 L5 10 V15 Z' },
  inn: {
    label: 'Inn',
    color: BLACK,
    path: 'M4 2 H5.2 V6 H6.2 V2 H7.4 V7 Q7.4 9 6.4 9.2 V16 H5 V9.2 Q4 9 4 7 Z M11 2 Q14 3 14 9 H12.6 V16 H11 Z',
  },
  hunting: { label: 'Hunting hut', color: BLACK, path: 'M9 3 L16 9 H14 V15 H4 V9 H2 Z M6 10 V13 H12 V10 Z' },
  cross: { label: 'Summit cross', color: BLACK, path: CROSS },
  chapel: {
    label: 'Chapel',
    color: BLACK,
    path: 'M8.3 1 H9.7 V3 H11.5 V4.4 H9.7 V7 A4.5 4.5 0 1 1 8.3 7 V4.4 H6.5 V3 H8.3 Z',
  },
  church: {
    label: 'Church',
    color: BLACK,
    path: 'M8.3 1 H9.7 V3 H11.5 V4.4 H9.7 V7 H13.5 V16 H4.5 V7 H8.3 V4.4 H6.5 V3 H8.3 Z',
  },
  castle: { label: 'Castle', color: BLACK, path: 'M3 3 H6 V6 H7.5 V3 H10.5 V6 H12 V3 H15 V15 H11 V11 H7 V15 H3 Z' },
  ruin: { label: 'Ruin', color: BLACK, path: 'M3 4 H6 V8 L8 10 L10 9 L12 12 H15 V15 H3 Z' },
  tower: { label: 'Tower', color: BLACK, path: 'M5 3 H13 V6 H11.5 V15 H6.5 V6 H5 Z' },
  monument: { label: 'Monument', color: BLACK, path: 'M9 2 L11 5 V12 H13 V15 H5 V12 H7 V5 Z' },
  wayside: {
    label: 'Cross or shrine',
    color: BLACK,
    path: 'M8.3 5 H9.7 V7.5 H12 V9 H9.7 V14 H8.3 V9 H6 V7.5 H8.3 Z',
  },
  cave: { label: 'Cave', color: BLACK, path: 'M2 15 V10 Q2 3 9 3 T16 10 V15 H12 V11 Q12 8 9 8 T6 11 V15 Z' },
  spring: { label: 'Spring', color: BLUE, path: 'M9 3 Q14 9 14 11.5 A5 5 0 0 1 4 11.5 Q4 9 9 3 Z' },
  waterfall: {
    label: 'Waterfall',
    color: BLUE,
    path: 'M3 3 H15 V5 H3 Z M4 6 H6 V12 H4 Z M8 6 H10 V14 H8 Z M12 6 H14 V12 H12 Z',
  },
  camping: { label: 'Campsite', color: BLUE, path: 'M9 3 L17 15 H1 Z M9 8 L5.5 13.5 H12.5 Z' },
  viewpoint: {
    label: 'Viewpoint',
    color: BLUE,
    path: 'M8.2 3 H9.8 V9 H8.2 Z M3.6 5.2 L4.8 4.1 L8 8.6 L6.9 9.4 Z M14.4 5.2 L13.2 4.1 L10 8.6 L11.1 9.4 Z M5 11 H13 V13 H5 Z',
  },
  liftstation: { label: 'Lift station', color: BLACK, path: 'M5 5 H13 V13 H5 Z' },
  station: { label: 'Railway station', color: RED, path: 'M3 5 H15 V13 H3 Z M5 7 V11 H13 V7 Z' },
  airport: {
    label: 'Airport',
    color: BLACK,
    path: 'M8 2 H10 V7 L16 11 V12.6 L10 10.6 V13.6 L12 15 V16 L9 15.2 L6 16 V15 L8 13.6 V10.6 L2 12.6 V11 L8 7 Z',
  },
  heliport: {
    label: 'Helipad',
    color: BLACK,
    path: 'M3 3 H15 V15 H3 Z M6 5 V13 H7.8 V9.9 H10.2 V13 H12 V5 H10.2 V8.1 H7.8 V5 Z',
  },
  parking: { label: 'Car park', color: BLUE, path: 'M3 3 H15 V15 H3 Z M7 5 V13 H8.6 V10 H9.5 A2.5 2.5 0 0 0 9.5 5 Z' },
  mast: {
    label: 'Radio mast',
    color: BLACK,
    path: 'M8.4 3 H9.6 L12 16 H10.4 L9 8 L7.6 16 H6 Z M4 2 H5.4 V7 H4 Z M12.6 2 H14 V7 H12.6 Z',
  },
  turbine: {
    label: 'Wind turbine',
    color: BLACK,
    path: 'M7.8 6.4 L9 0.5 L10.2 6.4 L16.5 10.8 L9 8.8 L1.5 10.8 Z M8.2 9.6 H9.8 L10.4 17 H7.6 Z',
  },
  phone: {
    label: 'Emergency phone',
    color: RED,
    path: 'M3 3 H15 V15 H3 Z M8 5 V8 H5 V10 H8 V13 H10 V10 H13 V8 H10 V5 Z',
  },
  ford: {
    label: 'Ford',
    color: BLUE,
    path: 'M2 6 Q5.5 3 9 6 T16 6 V8 Q12.5 11 9 8 T2 8 Z M2 11 Q5.5 8 9 11 T16 11 V13 Q12.5 16 9 13 T2 13 Z',
  },
};
