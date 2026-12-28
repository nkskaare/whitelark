// The looks of the vector maps (docs/PLAN-map-controls.md): each a set of colours for topo.ts, over the country's own
// (papers.ts). Standard is the country's own. A look changes colours and a few widths only, never which layers there are
// or how things are lettered, so changing it needs no new tiles. Colours are `#rrggbb` (look.ts).
import type { Paper } from './papers';

export type MapLook = 'standard' | 'winter' | 'contrast' | 'night';

export const MAP_LOOKS: { id: MapLook; name: string; note: string }[] = [
  { id: 'standard', name: 'Standard', note: "Each country's own colours" },
  { id: 'winter', name: 'Winter', note: 'Snow-white ground, winter routes stand out. Vector maps only' },
  {
    id: 'contrast',
    name: 'High contrast',
    note: 'For strong sun: white ground, dark lines and names. Vector maps only',
  },
  { id: 'night', name: 'Night', note: 'A dark map' },
];

/** The colours of the drawing that every country has the same, and those a country may leave to these. */
const SHARED = {
  halo: '#ffffff',
  ice: { fill: '#ddeff9', contour: '#5a9cc6', contourIndex: '#3f86b5' },
  iceEdge: '#7db6d6',
  snow: '#eef7fc',
  crevasse: '#4f8fb8',
  farm: '#f7efcf',
  built: '#ebe0d6',
  /** The closely built middle of a town. */
  city: '#e3d3c5',
  /** Parks, graveyards, sports grounds, ski slopes. */
  green: '#d5e6b5',
  /** Industry, quarries, runways. */
  works: '#dcdcdc',
  /** Bare ground: rock, what isn't said to be rock or scree (France), scree, moraine and the rest. */
  bare: { rock: '#d9d6d1', mineral: '#e0ddd8', scree: '#e6e3dd', moraine: '#ece9e2' },
  /** The pictures of scree and moraine dots, before their kind (patterns.ts). */
  dots: 'dots',
  /** The ground under dots, where the country's paper map has dots on white (Switzerland, Austria). */
  stone: '#f4f4f3',
  /** Rock drawn stroke by stroke (Switzerland, Austria), on land and on ice. */
  hachure: '#2b2826',
  iceHachure: '#1985c8',
  /** The ticks of drawn rock on the contour lines. */
  rockTicks: '#3d3833',
  scarp: '#6f6a64',
  barrier: '#4a2f27',
  building: '#8a827a',
  dam: '#4a4540',
  rail: '#55504b',
  bridge: '#2b2b2b',
  track: '#5b4a3a',
  path: '#3c3a38',
  boat: '#2f76a6',
  /** Marked winter routes and ski tracks, and how wide they are zoomed out and in. */
  winter: '#8e3a8c',
  winterWidth: [0.6, 1.4] as [number, number],
  power: '#8a827a',
  lift: '#2b2b2b',
  /** Contour lines, paths and trails this much wider than their usual width. */
  wider: 1,
  /** Heights: on the contour lines (on land, on ice), and of single points. */
  contourName: '#7d4f25',
  iceContourName: '#2f76a6',
  spot: '#4a4540',
  /** Names: towns, villages and summits; hamlets; passes and small signs; notes and areas; huts and other places to stay. */
  name: '#1f1d1b',
  hamletName: '#3c3a38',
  passName: '#5b4a3a',
  noteName: '#7b7267',
  hutName: '#8a2f28',
  /** European roads' numbers, on a green edge as on their signs. */
  euroRoad: { text: '#ffffff', edge: '#1f7a3f' },
};

/** What a country's own colours are, and may leave out (`Paper`). */
type OfPaper = Pick<
  Paper,
  | 'land'
  | 'wood'
  | 'water'
  | 'waterLine'
  | 'waterName'
  | 'contour'
  | 'contourIndex'
  | 'marsh'
  | 'road'
  | 'trail'
  | 'terrainName'
> &
  Required<Pick<Paper, 'park' | 'tunnel' | 'stoneContour'>> & {
    /** Higher ground when zoomed out, by its place in the paper's `heights`; none: the land's. */
    heights: string[];
  };
export type Colours = typeof SHARED & OfPaper;

/** For touring: snow on the ground and ice on the lakes, forest and summer trails pale, winter routes strong and blue. */
const WINTER: Partial<Colours> = {
  land: '#fafcff',
  heights: [],
  wood: { far: ['#d3e0da', '#dae5df', '#e2ebe6'], near: ['#d3e0da', '#dae5df', '#e2ebe6'] },
  water: '#cfe0ee',
  waterLine: '#9dbbd3',
  ice: { fill: '#e3f1fb', contour: '#5fa6cf', contourIndex: '#2f86b8' },
  bare: { rock: '#dfe3e8', mineral: '#e6e9ee', scree: '#eaedf1', moraine: '#eef1f5' },
  farm: '#f1f4f7',
  green: '#e4ede6',
  works: '#e2e5e9',
  marsh: 'marsh-winter',
  contour: '#7d8897',
  contourIndex: '#5a6675',
  stone: '#f3f5f8',
  stoneContour: ['#8d939c', '#666d78'],
  contourName: '#4f5965',
  track: '#8f8a84',
  path: '#a39d98',
  trail: '#c99a9a',
  winter: '#0b4fd6',
  winterWidth: [1.4, 3.2],
};

/** For strong sun: white ground, pale areas, and everything one reads or follows dark and a little stronger. */
const CONTRAST: Partial<Colours> = {
  land: '#ffffff',
  heights: [],
  wood: { far: ['#bfe3ac', '#c9e8b8', '#d6eec8'], near: ['#d2ecc4', '#daf0cd', '#e4f5da'] },
  water: '#9fd4f5',
  waterLine: '#0068a8',
  waterName: '#004a80',
  ice: { fill: '#e2f3fd', contour: '#1f7fb5', contourIndex: '#005a91' },
  iceEdge: '#1f7fb5',
  crevasse: '#005a91',
  farm: '#ffffff',
  built: '#ecdccf',
  city: '#dfc9b8',
  green: '#dff0c8',
  bare: { rock: '#d6d6d6', mineral: '#e2e2e2', scree: '#ebebeb', moraine: '#f3f3f3' },
  dots: 'dots-dark',
  rockTicks: '#000000',
  contour: '#8a4b12',
  contourIndex: '#5f2f05',
  stone: '#ffffff',
  stoneContour: ['#4a4a4a', '#000000'],
  hachure: '#000000',
  iceHachure: '#005a91',
  contourName: '#5f2f05',
  iceContourName: '#004a80',
  scarp: '#3a3a3a',
  barrier: '#000000',
  building: '#2b2b2b',
  dam: '#000000',
  rail: '#000000',
  bridge: '#000000',
  road: { motorway: '#c4000f', main: '#e8590c', other: '#ffe14d', edge: '#000000', mainEdge: '#000000' },
  track: '#000000',
  path: '#000000',
  trail: '#c4000f',
  boat: '#004a80',
  winter: '#7a007a',
  winterWidth: [1, 2.4],
  power: '#5a5a5a',
  lift: '#000000',
  spot: '#000000',
  name: '#000000',
  hamletName: '#000000',
  passName: '#3a2a1a',
  noteName: '#3a3a3a',
  hutName: '#8f0010',
  terrainName: '#000000',
  wider: 1.35,
};

/** Dark ground, light names, lines just strong enough. Every colour is said: a light one left over would shine. */
const NIGHT: Colours = {
  halo: '#0e1216',
  land: '#171c21',
  heights: [],
  wood: { far: ['#1c2a22', '#1e2c23', '#202e25'], near: ['#1c2a22', '#1e2c23', '#202e25'] },
  water: '#12344a',
  waterLine: '#3f86ad',
  waterName: '#8cc7e6',
  ice: { fill: '#263440', contour: '#4a7a96', contourIndex: '#6aa6c6' },
  iceEdge: '#4d7d99',
  snow: '#222e38',
  crevasse: '#6aa6c6',
  farm: '#24261f',
  built: '#2b2724',
  city: '#332c28',
  green: '#202b20',
  works: '#26282b',
  bare: { rock: '#2b2e31', mineral: '#272a2d', scree: '#24272a', moraine: '#212427' },
  marsh: 'marsh',
  dots: 'dots-light',
  rockTicks: '#a8a096',
  contour: '#8a6e4e',
  contourIndex: '#b8925f',
  stone: '#2b2a29',
  stoneContour: ['#77736d', '#9f9a92'],
  hachure: '#b5aea4',
  iceHachure: '#6aa6c6',
  contourName: '#c9a77a',
  iceContourName: '#8cc7e6',
  scarp: '#8f7a5e',
  barrier: '#c9a08f',
  building: '#8f887e',
  dam: '#a8a096',
  rail: '#a8a29a',
  bridge: '#8f8a84',
  tunnel: '#8f4a42',
  park: '#4f9a5b',
  road: { motorway: '#e0705f', main: '#e0705f', other: '#a7a196', edge: '#0e1216', mainEdge: '#0e1216' },
  track: '#a08b74',
  path: '#a9a296',
  trail: '#ff7a6b',
  boat: '#5fa6cf',
  winter: '#d58ad3',
  winterWidth: [0.8, 1.8],
  power: '#5b5751',
  lift: '#c4beb4',
  spot: '#c9c3b8',
  name: '#f1ede4',
  hamletName: '#cfc9be',
  passName: '#d3c2ab',
  noteName: '#a59d91',
  hutName: '#ffb1a4',
  terrainName: '#e3ded3',
  euroRoad: { text: '#ffffff', edge: '#1f7a3f' },
  wider: 1,
};

const LOOKS: Record<MapLook, Partial<Colours>> = { standard: {}, winter: WINTER, contrast: CONTRAST, night: NIGHT };

/** A country's drawing in a look: the look's colours over its own, over the shared ones. */
export function coloursOf(paper: Paper, look: MapLook): Colours {
  const own = {
    ...SHARED,
    park: paper.land,
    tunnel: paper.land,
    stoneContour: [paper.contour, paper.contourIndex] as [string, string],
    ...paper,
    heights: paper.heights?.map(([, c]) => c) ?? [],
  };
  return { ...own, ...LOOKS[look] };
}

/** The app's relief shading in a look (MapLibre's own colours in Standard), and the ground before any tile is there. */
export const SHADE: Record<MapLook, { shadow: string; highlight: string; accent: string; background: string }> = {
  standard: { shadow: '#000000', highlight: '#ffffff', accent: '#000000', background: '#ffffff' },
  winter: { shadow: '#3d5a80', highlight: '#ffffff', accent: '#3d5a80', background: '#ffffff' },
  contrast: { shadow: '#000000', highlight: '#ffffff', accent: '#000000', background: '#ffffff' },
  night: { shadow: '#000000', highlight: '#5b6672', accent: '#000000', background: NIGHT.land },
};

/** How a map of pictures shows in a look: Night turns a paper map's light and dark round, and dims imagery. */
export function pictureLook(
  look: MapLook,
  imagery: boolean,
  brightness: number,
): { min: number; max: number; grey: number } {
  if (look !== 'night') return { min: 0, max: brightness, grey: 0 };
  return imagery ? { min: 0, max: 0.35 * brightness, grey: -0.3 } : { min: 0.85 * brightness, max: 0.09, grey: -0.85 };
}
