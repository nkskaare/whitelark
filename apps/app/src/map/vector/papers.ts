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
  /** Glaciers, and the contour lines on them (ordinary, index); else pale blue with grey-blue lines. */
  ice?: { fill: string; contour: string; contourIndex: string };
  /** Higher ground in other colours when zoomed out: from which height (the tiles' `above`), lowest first. */
  heights?: [above: number, color: string][];
  contour: string;
  contourIndex: string;
  /** Farmland; else pale straw. */
  farm?: string;
  /** The borders of national parks and nature reserves, where the tiles have them (`park`). */
  park?: string;
  /** The tiles have contour lines between the fine ones too (`finest`), for close in. */
  finest?: true;
  /** Road tunnels are drawn too, dashed, in this colour. */
  tunnel?: string;
  /** Railways; else thin and dark grey. */
  rail?: string;
  /** Towns' ground; else pale brown. */
  built?: string;
  /** The closely built middle of a town; parks, sports grounds and ski slopes. Else pale. */
  city?: string;
  green?: string;
  /** Contour lines on rock and scree (ordinary, index), where the tiles say so (`stone`); else as on other land. */
  stoneContour?: [string, string];
  /** The country's rock is drawn, stroke by stroke (the tiles' `hachure`). */
  drawnRock?: true;
  /** Bare ground not said to be rock or scree gets light dots, as the country's paper map dots its scree. */
  bareDots?: true;
  /** The zoom the ordinary contour lines start at. */
  contourFrom: number;
  /** The zooms names and huts start at (the tiles say from which zoom each one is there). */
  from: { peak: number; village: number; river: number; hut: number; lift: number; boat?: number };
  /** A dot on each summit and pass, with its name beside it: more names find room. Else the name stands on it. */
  summitDot?: true;
  /** Names, heights and signs lie over the app's hillshade, not under it: readable on dark rock. */
  namesOver?: true;
  /** Springs, waterfalls and other small signs get their place before the spot heights: where the data is full of heights. */
  signsFirst?: true;
  /** So do names (and the signs with them): else a summit's height can take the place of its name. */
  namesFirst?: true;
  /** Scarps (sudden steps in the slope) in this colour, with teeth on the low side where the tiles say which it is
   *  (`side`), as on IGMI's sheets. Else thin grey lines. */
  scarp?: string;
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
  contour: '#c8803f',
  contourIndex: '#b0641f',
  contourFrom: 11,
  from: { peak: 9, village: 10, river: 10, hut: 11, lift: 11 },
  summitDot: true,
  namesOver: true,
  marsh: 'marsh',
  drawnRock: true, // where the new 1:50 000's sheets have it
  bareDots: true,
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

/** After Kartverket's own map: cream ground, browner with the height when zoomed out, yellow-green forest, white glaciers
 *  with clear blue lines, red main roads and red dashed trails. The ground's colours are measured on its tiles. */
export const KARTVERKET: Paper = {
  land: '#ffffed',
  wood: { far: ['#dfeda3', '#dfeda3', '#dfeda3'], near: ['#dfeda3', '#dfeda3', '#dfeda3'] },
  water: '#d6f7fd',
  waterLine: '#35a9dc',
  waterName: '#0f5fd0',
  ice: { fill: '#fdfeff', contour: '#4db4e2', contourIndex: '#1f9bd6' },
  heights: [
    [500, '#fff1c9'],
    [600, '#fff1c9'],
    [900, '#faebc1'],
    [1000, '#f5e4b7'],
    [1200, '#f5e4b7'],
    [1500, '#e9d4ae'],
    [1800, '#dec2a6'],
    [2000, '#dcbfa3'],
  ],
  contour: '#c8935f',
  contourIndex: '#b57a42',
  farm: '#fcf1b0',
  park: '#2f9a3c',
  finest: true,
  tunnel: '#ee7f78',
  rail: '#1a1a1a',
  built: '#f0d8c6',
  city: '#f0c7a4',
  green: '#b2c76f',
  contourFrom: 11,
  from: { peak: 11, village: 11, river: 12, hut: 11, lift: 12, boat: 10 },
  namesOver: true,
  namesFirst: true,
  marsh: 'marsh',
  road: { motorway: '#d3141c', main: '#d3141c', other: '#ffffff', edge: '#6d6a66', mainEdge: '#a30f16' },
  trail: '#c4161e',
  terrainName: '#1a1a1a',
  italic: false,
};

/** After swisstopo's national map: white ground, brown contour lines that turn grey on rock and scree, blue ones on ice, its
 *  own drawing of the rock, red main roads and yellow others. */
export const SWISSTOPO: Paper = {
  land: '#fffdf1',
  wood: { far: ['#c3e0ae', '#cbe5b8', '#d8ebc9'], near: ['#d3e9c4', '#d9ecce', '#e4f1da'] },
  water: '#c3e4f6',
  waterLine: '#2f8fc9',
  waterName: '#1b6aa8',
  ice: { fill: '#eef8fd', contour: '#5fb0dd', contourIndex: '#3594cb' },
  contour: '#bd8a50',
  contourIndex: '#a06c30',
  stoneContour: ['#65615d', '#3f3c39'],
  drawnRock: true,
  park: '#4f9a5b',
  tunnel: '#e0a39a',
  contourFrom: 12,
  from: { peak: 10, village: 10, river: 12, hut: 12, lift: 11 },
  summitDot: true,
  namesOver: true,
  namesFirst: true,
  marsh: 'marsh',
  road: { motorway: '#e2703a', main: '#e8574a', other: '#ffe98f', edge: '#6d6a66', mainEdge: '#8f2f26' },
  trail: '#c4161e',
  terrainName: '#3f3c39',
  italic: false,
};
