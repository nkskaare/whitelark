// What differs between the countries' maps in our one drawing of them (topo.ts): the colours and the lettering of the
// paper map people there know. Colours are `#rrggbb` (look.ts).

export interface Paper {
  land: string;
  /** Forest (conifer, broadleaf, birch) when zoomed out and in. */
  wood: { far: [string, string, string]; near: [string, string, string] };
  water: string;
  /** Shores, streams and rivers. */
  waterLine: string;
  /** Names of lakes, rivers and glaciers. */
  waterName: string;
  contour: string;
  contourIndex: string;
  /** The zoom the ordinary contour lines start at. */
  contourFrom: number;
  /** The zooms names and huts start at (the tiles say from which zoom each one is there). */
  from: { peak: number; village: number; river: number; hut: number; lift: number };
  /** A dot on each summit and pass, with its name beside it: more names find room. Else the name stands on it. */
  summitDot?: true;
  /** Names, heights and signs lie over the app's hillshade, not under it: readable on dark rock. */
  namesOver?: true;
  /** Springs, waterfalls and other small signs get their place before the spot heights: where the data is full of heights. */
  signsFirst?: true;
  /** Scarps (sudden steps in the slope) in this colour, with teeth on the low side where the tiles say which it is
   *  (`side`), as on IGMI's sheets. Else thin grey lines. */
  scarp?: string;
  /** Rock as IGMI's hachures: darker ticks down the slope in three uneven rows, over the contour lines. Else grey
   *  ticks on the lines. */
  rockStrokes?: true;
  /** The picture bogs are filled with (patterns.ts). */
  marsh: string;
  road: { motorway: string; main: string; other: string; edge: string; mainEdge: string };
  trail: string;
  terrainName: string;
  /** Terrain and water names in italics. */
  italic: boolean;
}

/** Calm colours of our own, near IGMI's sheets: Italy. */
export const IGMI: Paper = {
  land: '#fbfaf6',
  wood: { far: ['#a9cf97', '#b7d8a2', '#c3ddb0'], near: ['#cbe3be', '#d3e8c5', '#dcebd0'] },
  water: '#a9d3ee',
  waterLine: '#4a93c4',
  waterName: '#2f76a6',
  contour: '#b07a46',
  contourIndex: '#94602f',
  contourFrom: 13,
  from: { peak: 11.5, village: 11, river: 13, hut: 12, lift: 12 },
  signsFirst: true,
  scarp: '#9a6a3c', // IGMI's legend: a brown line with teeth, like an embankment's
  rockStrokes: true, // IGMI's legend: rock in black strokes
  marsh: 'marsh',
  road: { motorway: '#e2894a', main: '#f3bd6b', other: '#ffffff', edge: '#7b7267', mainEdge: '#7b7267' },
  trail: '#c0342b',
  terrainName: '#1f1d1b',
  italic: false,
};

/** After Lantmäteriet's own map: cream ground, pale forest, clear blue water, brown bogs, red roads, italic names. */
export const LANTMATERIET: Paper = {
  land: '#fffff1',
  wood: { far: ['#d6eecb', '#dcf1cf', '#e2f3d6'], near: ['#e0f4d8', '#e5f6dc', '#eaf7e0'] },
  water: '#cbeaff',
  waterLine: '#3aa4e4',
  waterName: '#1b74bd',
  contour: '#c08a5a',
  contourIndex: '#a8703f',
  contourFrom: 12,
  from: { peak: 11.5, village: 11, river: 13, hut: 12, lift: 12 },
  marsh: 'marsh-brown',
  road: { motorway: '#d9582f', main: '#c0532f', other: '#ffffff', edge: '#857d75', mainEdge: '#9c3f20' },
  trail: '#b52f6b',
  terrainName: '#4a4743',
  italic: true,
};

/** After BEV's own map: white ground, pale green forest, red motorways and yellow roads. Its 1:250 000 has names and
 *  huts worth showing early. */
export const BEV: Paper = {
  land: '#fdfdfb',
  wood: { far: ['#c5dcb4', '#cde1bd', '#d5e6c7'], near: ['#d5e6c6', '#dbead0', '#e2eed8'] },
  water: '#b5dcf2',
  waterLine: '#3f97cc',
  waterName: '#1f6fa5',
  contour: '#b98a5c',
  contourIndex: '#a06c3c',
  contourFrom: 11,
  from: { peak: 9, village: 10, river: 10, hut: 11, lift: 11 },
  summitDot: true,
  marsh: 'marsh',
  road: { motorway: '#d8432f', main: '#f0a04a', other: '#ffe27a', edge: '#8a7f70', mainEdge: '#8f3a22' },
  trail: '#c0342b',
  terrainName: '#6a5a48',
  italic: false,
};

/** After IGN's own hiking map: white ground, fresh green forest, blue water, orange-brown contour lines, red and
 *  yellow roads. */
export const IGN: Paper = {
  land: '#fdfdfb',
  wood: { far: ['#bddca6', '#c8e3b0', '#dbebc9'], near: ['#d0e8bf', '#daeec9', '#e8f2db'] },
  water: '#aedcf3',
  waterLine: '#3a93cc',
  waterName: '#1d6ea8',
  contour: '#c78a4e',
  contourIndex: '#b06f33',
  contourFrom: 13,
  from: { peak: 11, village: 10, river: 11, hut: 12, lift: 12 },
  summitDot: true,
  namesOver: true,
  marsh: 'marsh',
  road: { motorway: '#d8432f', main: '#ee8f3f', other: '#ffe89a', edge: '#8a7f70', mainEdge: '#93452a' },
  trail: '#c2315f',
  terrainName: '#4a4743',
  italic: false,
};
