// Parsing the notation snow observers write: grain forms, hand hardness, wetness, fracture character and stability
// tests (ECTP12@85cmQ1, CTM12@85cmQ1, PST 25/100 END 74, RB3 (wB), LBT@27cm(Q2), STM55cmQ1…). Source-neutral: an
// adapter hands it strings, whichever country or service they came from. Tolerant of spacing, case, brackets and a
// missing @ or cm; never throws. What it can't read comes back undefined (or as an 'unknown' test with the raw text).
import {
  GRAIN_CLASSES,
  HARDNESS,
  WETNESS,
  type FractureCharacter,
  type GrainClass,
  type GrainForm,
  type Hardness,
  type Range,
  type StabilityTest,
  type TapLoad,
  type Wetness,
} from './snowpack';

/** A grain form or subclass: names in English and Norwegian (NVE's translation of IACS 2009) and what it looks like. */
export type GrainInfo = { code: string; cls: GrainClass; en: string; no: string; looks: string };

/** IACS 2009 classes and subclasses, as in NVE's field handbook (2025), pp. 15–19. */
export const GRAIN_FORMS: GrainInfo[] = [
  { code: 'PP', cls: 'PP', en: 'Precipitation particles', no: 'Nedbørpartikler', looks: 'new snow crystals' },
  { code: 'PPco', cls: 'PP', en: 'Columns', no: 'Søyler', looks: 'prism-like crystals, solid or hollow' },
  { code: 'PPnd', cls: 'PP', en: 'Needles', no: 'Nåler', looks: 'needle-like, nearly cylindrical' },
  { code: 'PPpl', cls: 'PP', en: 'Plates', no: 'Plater', looks: 'plate-like, mostly hexagonal' },
  {
    code: 'PPsd',
    cls: 'PP',
    en: 'Stellars, dendrites',
    no: 'Stjerner, dendritter',
    looks: 'star-like six-armed crystals',
  },
  {
    code: 'PPir',
    cls: 'PP',
    en: 'Irregular crystals',
    no: 'Uregelmessige krystaller',
    looks: 'small crystals grown together',
  },
  { code: 'PPgp', cls: 'PP', en: 'Graupel', no: 'Sprøhagl', looks: 'heavily rimed, round or conical particles' },
  { code: 'PPhl', cls: 'PP', en: 'Hail', no: 'Ishagl', looks: 'layered ice balls' },
  { code: 'PPip', cls: 'PP', en: 'Ice pellets', no: 'Iskorn', looks: 'small clear ice balls' },
  { code: 'PPrm', cls: 'PP', en: 'Rime', no: 'Tåkerim', looks: 'irregular deposits pointing into the wind' },
  { code: 'MM', cls: 'MM', en: 'Machine-made snow', no: 'Kunstsnø', looks: 'artificial snow' },
  {
    code: 'MMrp',
    cls: 'MM',
    en: 'Round polycrystalline particles',
    no: 'Runde polykrystallinske partikler',
    looks: 'small round frozen droplets',
  },
  { code: 'MMci', cls: 'MM', en: 'Crushed ice particles', no: 'Knuste ispartikler', looks: 'ice fragments' },
  {
    code: 'DF',
    cls: 'DF',
    en: 'Decomposing and fragmented particles',
    no: 'Fragmenterte nedbørpartikler',
    looks: 'new snow breaking down',
  },
  {
    code: 'DFdc',
    cls: 'DF',
    en: 'Partly decomposed particles',
    no: 'Delvis nedbrutte nedbørpartikler',
    looks: 'new snow crystals still recognisable, partly rounded',
  },
  {
    code: 'DFbk',
    cls: 'DF',
    en: 'Wind-broken particles',
    no: 'Nedbørpartikler brutt i stykker av vind',
    looks: 'fragments of crystals broken by the wind',
  },
  { code: 'RG', cls: 'RG', en: 'Rounded grains', no: 'Avrundede korn', looks: 'small round, well-bonded grains' },
  {
    code: 'RGsr',
    cls: 'RG',
    en: 'Small rounded particles',
    no: 'Små avrundede partikler',
    looks: 'round grains under 0.25 mm, strongly bonded',
  },
  {
    code: 'RGlr',
    cls: 'RG',
    en: 'Large rounded particles',
    no: 'Store avrundede partikler',
    looks: 'round grains, well bonded',
  },
  {
    code: 'RGwp',
    cls: 'RG',
    en: 'Wind packed',
    no: 'Vindpakket',
    looks: 'small broken grains packed by the wind, well bonded',
  },
  {
    code: 'RGxf',
    cls: 'RG',
    en: 'Faceted rounded particles',
    no: 'Fasetterte avrundede partikler',
    looks: 'rounded grains starting to grow facets',
  },
  {
    code: 'FC',
    cls: 'FC',
    en: 'Faceted crystals',
    no: 'Fasetterte krystaller',
    looks: 'angular crystals with flat faces, poorly bonded',
  },
  {
    code: 'FCso',
    cls: 'FC',
    en: 'Solid faceted particles',
    no: 'Massivt fasetterte partikler',
    looks: 'solid angular crystals',
  },
  {
    code: 'FCsf',
    cls: 'FC',
    en: 'Near-surface faceted particles',
    no: 'Partikler fasetterte nær overflaten',
    looks: 'angular crystals grown near the surface',
  },
  {
    code: 'FCxr',
    cls: 'FC',
    en: 'Rounding faceted particles',
    no: 'Avrundede fasetterte partikler',
    looks: 'angular crystals with corners rounding off',
  },
  {
    code: 'DH',
    cls: 'DH',
    en: 'Depth hoar',
    no: 'Begerkrystaller',
    looks: 'large hollow, striated cup-shaped crystals',
  },
  { code: 'DHcp', cls: 'DH', en: 'Hollow cups', no: 'Hule kopper', looks: 'striated hollow cups' },
  { code: 'DHpr', cls: 'DH', en: 'Hollow prisms', no: 'Hule prismer', looks: 'hollow prisms with few striations' },
  {
    code: 'DHch',
    cls: 'DH',
    en: 'Chains of depth hoar',
    no: 'Lenker av begerkrystaller',
    looks: 'hollow crystals linked in chains',
  },
  {
    code: 'DHla',
    cls: 'DH',
    en: 'Large striated crystals',
    no: 'Store, furete krystaller',
    looks: 'large heavily striated crystals',
  },
  {
    code: 'DHxr',
    cls: 'DH',
    en: 'Rounding depth hoar',
    no: 'Avrundede begerkrystaller',
    looks: 'depth hoar with corners rounding off',
  },
  {
    code: 'SH',
    cls: 'SH',
    en: 'Surface hoar',
    no: 'Overflaterim',
    looks: 'feathery flat crystals, frost grown on the surface',
  },
  {
    code: 'SHsu',
    cls: 'SH',
    en: 'Surface hoar crystals',
    no: 'Overflaterim',
    looks: 'feathery flat crystals, sometimes needles',
  },
  {
    code: 'SHcv',
    cls: 'SH',
    en: 'Cavity or crevasse hoar',
    no: 'Hulromsrim og sprekkerim',
    looks: 'hoar grown in cavities',
  },
  {
    code: 'SHxr',
    cls: 'SH',
    en: 'Rounding surface hoar',
    no: 'Avrundet overflaterim',
    looks: 'surface hoar with edges rounding off',
  },
  { code: 'MF', cls: 'MF', en: 'Melt forms', no: 'Smelteformer', looks: 'grains that have melted and refrozen' },
  {
    code: 'MFcl',
    cls: 'MF',
    en: 'Clustered rounded grains',
    no: 'Sammensmeltede avrundede korn',
    looks: 'wet round grains held together in clusters',
  },
  {
    code: 'MFpc',
    cls: 'MF',
    en: 'Rounded polycrystals',
    no: 'Avrundede polykrystaller',
    looks: 'grains frozen together into solid clumps',
  },
  { code: 'MFsl', cls: 'MF', en: 'Slush', no: 'Sørpe', looks: 'grains swimming in water' },
  { code: 'MFcr', cls: 'MF', en: 'Melt-freeze crust', no: 'Smelte-fryse-skare', looks: 'a crust of refrozen grains' },
  { code: 'IF', cls: 'IF', en: 'Ice formations', no: 'Istyper', looks: 'ice' },
  { code: 'IFil', cls: 'IF', en: 'Ice layer', no: 'Islag', looks: 'a horizontal or sloping ice layer' },
  { code: 'IFic', cls: 'IF', en: 'Ice column', no: 'Is-søyle', looks: 'vertical ice' },
  { code: 'IFbi', cls: 'IF', en: 'Basal ice', no: 'Basal-is', looks: 'ice on the ground' },
  { code: 'IFrc', cls: 'IF', en: 'Rain crust', no: 'Regnskare', looks: 'a thin clear ice film from rain' },
  { code: 'IFsc', cls: 'IF', en: 'Sun crust', no: 'Solskare', looks: 'a thin clear glaze from the sun' },
];

const GRAIN_BY_CODE = new Map(GRAIN_FORMS.map((g) => [g.code.toLowerCase(), g]));
export const grainInfo = (g: GrainForm): GrainInfo | undefined =>
  GRAIN_BY_CODE.get((g.sub ?? g.cls).toLowerCase()) ?? GRAIN_BY_CODE.get(g.cls.toLowerCase());

/** Grains that make persistent weak layers: facets, depth hoar, surface hoar (also while they round). */
/** The IACS 2009 colour of each main grain class, as snow profiles draw them. */
export const GRAIN_COLORS: Record<GrainClass, string> = {
  PP: '#00ff00',
  MM: '#ffd700',
  DF: '#228b22',
  RG: '#ffb6c1',
  FC: '#add8e6',
  DH: '#0000ff',
  SH: '#ff00ff',
  MF: '#ff0000',
  IF: '#00ffff',
};

export const isPersistentGrain = (g?: GrainForm) => !!g && (g.cls === 'FC' || g.cls === 'DH' || g.cls === 'SH');

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const notGiven = (s: string) =>
  !s || /^(n\/a|not\s+(given|specified|observed)|ikke\s+(gitt|angitt|observert)|unknown|ukjent)$/i.test(s);

/** A grain form code: class (RG) or subclass (MFcr, FCxr). */
export function parseGrain(s: string | null | undefined): GrainForm | undefined {
  const raw = clean(s);
  const m = /^([A-Za-z]{2})([a-z]{2})?\b/.exec(raw);
  if (!m) return undefined;
  const cls = m[1].toUpperCase() as GrainClass;
  if (!GRAIN_CLASSES.includes(cls)) return undefined;
  return { cls, ...(m[2] ? { sub: cls + m[2].toLowerCase() } : {}), raw };
}

const HARD_RE = /^(4F|1F|F|P|K|I)/i;

/** One hardness at the start of s, and how much of s it took. */
function hardnessAt(s: string): [Hardness, number] | undefined {
  const m = HARD_RE.exec(s);
  if (!m) return undefined;
  const base = m[1].toUpperCase() as Hardness['base'];
  let n = m[1].length,
    mod: Hardness['mod'] = 0;
  if (s[n] === '+') (mod = 1), n++;
  // A minus is the − step unless another hardness follows it (then it joins a range: 4F-1F).
  else if ((s[n] === '-' || s[n] === '−') && !HARD_RE.test(s.slice(n + 1).trim())) (mod = -1), n++;
  return [{ base, mod, index: HARDNESS.indexOf(base) * 3 + mod + 2 }, n];
}

/** Hand hardness, one (P, 4F+) or a range top to bottom (4F-1F, " F-4F", P-K). */
export function parseHardness(s: string | null | undefined): Range<Hardness> | undefined {
  const t = clean(s).replace(/\s/g, '');
  const a = hardnessAt(t);
  if (!a) return undefined;
  let rest = t.slice(a[1]);
  if (rest[0] !== '-' && rest[0] !== '−') return { from: a[0] };
  rest = rest.slice(1);
  const b = hardnessAt(rest);
  return b ? { from: a[0], to: b[0] } : { from: a[0] };
}

/** Wetness, one (D) or a range (D-M). */
export function parseWetness(s: string | null | undefined): Range<Wetness> | undefined {
  const m = /^([DMWVS])(?:\s*[-−]\s*([DMWVS]))?$/i.exec(clean(s));
  if (!m) return undefined;
  const from = m[1].toUpperCase() as Wetness,
    to = m[2]?.toUpperCase() as Wetness | undefined;
  return WETNESS.includes(from) ? { from, ...(to ? { to } : {}) } : undefined;
}

const FRACTURE_NAMES: [RegExp, NonNullable<FractureCharacter['type']>][] = [
  [/sudden\s+plan(a)?r/i, 'SP'],
  [/sudden\s+collapse/i, 'SC'],
  [/progressive\s+compression/i, 'PC'],
  [/resistant\s+planar/i, 'RP'],
  [/non[-\s]?planar|break/i, 'BRK'],
];

/** Fracture character, wherever it sits in s: Q1–Q3, SP/SC/PC/RP/BRK, or the type spelled out. */
export function parseFracture(s: string | null | undefined): FractureCharacter | undefined {
  const t = clean(s);
  if (notGiven(t)) return undefined;
  const q = /(?:\b|CM)Q\s*([123])(?!\d)/i.exec(t)?.[1];
  const code = /(?:\b|CM)(SP|SC|PC|RP|BRK)\b/i.exec(t)?.[1]?.toUpperCase() as FractureCharacter['type'] | undefined;
  const named = code ?? FRACTURE_NAMES.find(([re]) => re.test(t))?.[1];
  if (!q && !named) return undefined;
  return { ...(q ? { quality: `Q${q}` as FractureCharacter['quality'] } : {}), ...(named ? { type: named } : {}) };
}

/** Compression taps to the load they were given at: 1–10 easy, 11–20 moderate, 21–30 hard. */
export const loadOfTaps = (taps: number): TapLoad => (taps <= 10 ? 'E' : taps <= 20 ? 'M' : 'H');

/** The depth in a test's notation: "@85cm", "@ 85 cm", "@85", "55cm". */
function depthOf(s: string): number | undefined {
  const m = /@\s*(\d+(?:[.,]\d+)?)\s*(?:CM)?|(\d+(?:[.,]\d+)?)\s*CM/i.exec(s);
  const v = m && (m[1] ?? m[2]);
  return v ? Number(v.replace(',', '.')) : undefined;
}

/** A stability test from its notation. Unrecognised text gives { kind: 'unknown', raw }. */
export function parseTest(s: string | null | undefined): StabilityTest | undefined {
  const raw = clean(s);
  if (notGiven(raw)) return undefined;
  const t = raw.toUpperCase();
  const common = (rest: string) => {
    const depthCm = depthOf(rest),
      fracture = parseFracture(rest);
    return { raw, ...(depthCm != null ? { depthCm } : {}), ...(fracture ? { fracture } : {}) };
  };
  let m: RegExpExecArray | null;
  if ((m = /^ECT\s*(PV|P|N|X)\s*(\d+)?(?:\s*\/\s*(\d+))?/.exec(t))) {
    const result = m[1] as 'PV' | 'P' | 'N' | 'X';
    return {
      kind: 'ECT',
      result,
      ...(m[2] ? { taps: +m[2] } : {}),
      ...(m[3] ? { tapsPropagation: +m[3] } : {}),
      ...common(t.slice(m[0].length)),
    };
  }
  if ((m = /^PST\s*(\d+)\s*\/\s*(\d+)\s*\(?\s*(END|ARR|SF)\s*\)?\s*(?:@\s*)?(\d+)?/.exec(t))) {
    const result = ({ END: 'End', ARR: 'Arr', SF: 'SF' } as const)[m[3] as 'END' | 'ARR' | 'SF'];
    const rest = common(t.slice(m[0].length));
    return { kind: 'PST', cutCm: +m[1], columnCm: +m[2], result, ...rest, ...(m[4] ? { depthCm: +m[4] } : {}) };
  }
  if ((m = /^RB\s*([1-7])(?:\s*[-−]\s*([1-7]))?\s*(?:\(\s*)?(WB|MB|EB|PR|PB)?/.exec(t))) {
    const release = m[3]
      ? ({ WB: 'whole', MB: 'most', EB: 'edge', PR: 'part', PB: 'part' } as const)[m[3] as 'WB']
      : undefined;
    return {
      kind: 'RB',
      score: +m[1],
      ...(m[2] ? { scoreTo: +m[2] } : {}),
      ...(release ? { release } : {}),
      ...common(t.slice(m[0].length)),
    };
  }
  if ((m = /^CT\s*([VEMHN])?\s*(\d+)?/.exec(t)) && (m[1] || m[2])) {
    const taps = m[2] ? +m[2] : undefined;
    const load = (m[1] as TapLoad | undefined) ?? loadOfTaps(taps!);
    return { kind: 'CT', load, ...(taps != null ? { taps } : {}), ...common(t.slice(m[0].length)) };
  }
  if ((m = /^(?:LBT|LB|LILLE\s*BLOKK\w*)/.exec(t))) return { kind: 'LBT', ...common(t.slice(m[0].length)) };
  if ((m = /^ST\s*([VEMHN])/.exec(t))) return { kind: 'ST', load: m[1] as TapLoad, ...common(t.slice(m[0].length)) };
  return { kind: 'unknown', raw };
}
