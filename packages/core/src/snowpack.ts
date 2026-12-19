// The snowpack as observers record it: a snow profile (layers, temperatures, densities) and stability tests. Follows
// the international classification (IACS 2009) and the test notation in NVE's field handbook (Felthåndbok for snø-
// og skredobservasjoner, 2025), which is the CAA/CAAML notation, so any country's observations can map onto it.
// Depths are centimetres from the snow surface down, as in the test notation; a profile's total depth turns them
// into height above the ground (how profiles are drawn).

/** IACS main grain classes. */
export const GRAIN_CLASSES = ['PP', 'MM', 'DF', 'RG', 'FC', 'DH', 'SH', 'MF', 'IF'] as const;
export type GrainClass = (typeof GRAIN_CLASSES)[number];
/** A grain form: its class and, if given, the subclass code (MFcr, FCxr…). `raw` is what the source said. */
export type GrainForm = { cls: GrainClass; sub?: string; raw: string };

/** Hand hardness: fist, four fingers, one finger, pencil, knife, ice. */
export const HARDNESS = ['F', '4F', '1F', 'P', 'K', 'I'] as const;
export type HardnessBase = (typeof HARDNESS)[number];
/**
 * A hand hardness with its − / + step. `index` orders all of them, F− = 1 … I+ = 18, for drawing and comparing
 * (one hardness step is 3).
 */
export type Hardness = { base: HardnessBase; mod: -1 | 0 | 1; index: number };

/** Liquid water content: dry, moist, wet, very wet, soaked. */
export const WETNESS = ['D', 'M', 'W', 'V', 'S'] as const;
export type Wetness = (typeof WETNESS)[number];

/** A value that may span a range, e.g. hardness 4F-1F (top to bottom of a layer) or wetness D-M. */
export type Range<T> = { from: T; to?: T };

export type SnowLayer = {
  /** Depth of the layer's top below the surface (cm). */
  topCm: number;
  thicknessCm: number;
  grain?: GrainForm;
  grain2?: GrainForm;
  grainSizeMm?: { avg: number; max?: number };
  hardness?: Range<Hardness>;
  wetness?: Range<Wetness>;
  /** The observer marked this layer (or part of it) as the critical one. */
  critical?: 'whole' | 'upper' | 'lower';
  comment?: string;
};

/**
 * How the fracture looked: Q1 clean and planar, the block slides off; Q2 mostly planar; Q3 rough. Or the fracture
 * type: SP sudden planar, SC sudden collapse, PC progressive compression, RP resistant planar, BRK non-planar break.
 */
export type FractureCharacter = { quality?: 'Q1' | 'Q2' | 'Q3'; type?: 'SP' | 'SC' | 'PC' | 'RP' | 'BRK' };

/** Compression-type load: V on cutting out, E easy (taps 1–10, wrist), M moderate (11–20, elbow), H hard (21–30, shoulder), N no fracture. */
export type TapLoad = 'V' | 'E' | 'M' | 'H' | 'N';

export type StabilityTest = {
  /** The notation as the source wrote it, when there was one. */
  raw?: string;
  /** Depth of the fracture below the surface (cm). */
  depthCm?: number;
  fracture?: FractureCharacter;
  /** The observer's own rating of the stability. */
  observerRating?: 'good' | 'medium' | 'poor';
  comment?: string;
} & (
  | /** Extended column test: PV propagates on isolation, P propagates after taps, N fractures without propagating, X no fracture. */
  { kind: 'ECT'; result: 'PV' | 'P' | 'N' | 'X'; taps?: number; tapsPropagation?: number }
  /** Compression test. */
  | { kind: 'CT'; load: TapLoad; taps?: number }
  /** Propagation saw test: the saw had cut `cutCm` of a `columnCm` column; End = across the column, Arr = arrested, SF = slab fracture. */
  | { kind: 'PST'; cutCm: number; columnCm: number; result: 'End' | 'Arr' | 'SF' }
  /** Rutschblock 1–7 (a range like RB4-5 keeps `scoreTo`), and how much of the block released. */
  | { kind: 'RB'; score: number; scoreTo?: number; release?: 'whole' | 'most' | 'edge' | 'part' }
  /** Small block test (lille blokktest): finds the weak layer; no load score. */
  | { kind: 'LBT' }
  /** Shovel shear test, e.g. STM55cmQ1. */
  | { kind: 'ST'; load: TapLoad }
  /** Not understood: only `raw` is kept. */
  | { kind: 'unknown' }
);

export type SnowProfile = {
  totalCm?: number;
  /** Dug down to the ground. */
  toGround?: boolean;
  aspectDeg?: number;
  slopeDeg?: number;
  /** Top down. */
  layers: SnowLayer[];
  temperatures: { depthCm: number; c: number }[];
  densities: { topCm: number; thicknessCm: number; kgm3: number }[];
  tests: StabilityTest[];
  airC?: number;
  comment?: string;
};
