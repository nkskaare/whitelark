// Snow profiles and stability tests in plain language: what was recorded, and what NVE's field handbook (2025) says
// it usually means. A reading aid for people who don't read the notation, not an assessment of any slope: the
// original notation is always shown next to it. Dry snow only for now (the handbook's wet-snow and glide tables
// work differently).
import {
  type FractureCharacter,
  type Hardness,
  type HardnessBase,
  type SnowLayer,
  type SnowProfile,
  type StabilityTest,
  type TapLoad,
  type Wetness,
} from './snowpack';
import { grainInfo, isPersistentGrain } from './snowNotation';

export const INSIGHT_NOTE =
  'What the observer recorded, as the field handbook reads it. Not an assessment of this slope.';

/** The handbook's stability classes for dry snow (p. 8). */
export type Stability = 'very-poor' | 'poor' | 'moderate' | 'good';
export const STABILITY_WORDS: Record<Stability, string> = {
  'very-poor': 'very poor',
  poor: 'poor',
  moderate: 'moderate',
  good: 'good',
};
/** Absolute colours for the classes: the same everywhere in the app. */
export const STABILITY_COLORS: Record<Stability, string> = {
  'very-poor': '#e3001b',
  poor: '#ff8c00',
  moderate: '#ffd400',
  good: '#22a447',
};
const STABILITY_ORDER: Stability[] = ['very-poor', 'poor', 'moderate', 'good'];
export const worstStability = (a?: Stability, b?: Stability) =>
  !a ? b : !b ? a : STABILITY_ORDER[Math.min(STABILITY_ORDER.indexOf(a), STABILITY_ORDER.indexOf(b))];

const HARD_WORDS: Record<HardnessBase, [string, string]> = {
  F: ['very soft', 'a fist goes in'],
  '4F': ['soft', 'four fingers go in'],
  '1F': ['medium hard', 'one finger goes in'],
  P: ['hard', 'a pencil goes in'],
  K: ['very hard', 'only a knife goes in'],
  I: ['ice', 'too hard for a knife'],
};
export const hardnessWords = (h: Hardness) => HARD_WORDS[h.base][0];
const WET_WORDS: Record<Wetness, string> = { D: 'dry', M: 'moist', W: 'wet', V: 'very wet', S: 'slush' };
export const wetnessWords = (w: Wetness) => WET_WORDS[w];

/** "hard (a pencil goes in) rounded grains, 0.5 mm, dry, 20 cm thick". */
export function layerText(l: SnowLayer): string {
  const g = l.grain && grainInfo(l.grain);
  const h =
    l.hardness &&
    (l.hardness.to && l.hardness.to.base !== l.hardness.from.base
      ? `${hardnessWords(l.hardness.from)} to ${hardnessWords(l.hardness.to)}`
      : `${hardnessWords(l.hardness.from)} (${HARD_WORDS[l.hardness.from.base][1]})`);
  const w =
    l.wetness &&
    (l.wetness.to ? `${WET_WORDS[l.wetness.from]} to ${WET_WORDS[l.wetness.to]}` : WET_WORDS[l.wetness.from]);
  const parts = [
    [h, g ? g.en.toLowerCase() : 'snow'].filter(Boolean).join(' '),
    l.grainSizeMm && `${l.grainSizeMm.avg}${l.grainSizeMm.max ? `–${l.grainSizeMm.max}` : ''} mm`,
    w,
    `${Math.round(l.thicknessCm)} cm thick`,
  ];
  return parts.filter(Boolean).join(', ');
}

/** What a grain form looks like, and why it matters when it is a persistent weak layer. */
export function grainText(l: SnowLayer): string | undefined {
  const g = l.grain && grainInfo(l.grain);
  if (!g) return undefined;
  return isPersistentGrain(l.grain)
    ? `${g.en}: ${g.looks}. Bonds poorly and can stay weak for weeks.`
    : `${g.en}: ${g.looks}.`;
}

/** The handbook's stability class for a test, where its table gives one (ECT and Rutschblock). */
export function testStability(t: StabilityTest): Stability | undefined {
  if (t.kind === 'ECT') {
    if (t.result === 'PV') return 'very-poor';
    if (t.result === 'P')
      return t.taps == null ? 'poor' : t.taps < 14 ? 'very-poor' : t.taps <= 22 ? 'poor' : 'moderate';
    if (t.result === 'N') return t.taps != null && t.taps > 10 ? 'good' : 'moderate';
    return 'good';
  }
  if (t.kind === 'RB') {
    const whole = t.release !== 'part' && t.release !== 'edge',
      s = t.score;
    if (s === 1 || (s === 2 && whole)) return 'very-poor';
    if (s === 2 || (s === 3 && whole)) return 'poor';
    if (s === 3 || (s <= 5 && whole)) return 'moderate';
    return 'good';
  }
  return undefined;
}

const LOAD_WORDS: Record<TapLoad, string> = {
  V: 'while it was being cut out',
  E: 'with light taps from the wrist',
  M: 'with moderate taps from the elbow',
  H: 'with hard taps from the shoulder',
  N: '',
};
const RB_WORDS = [
  '',
  'while it was being dug or sawn out',
  'when a skier stepped onto it',
  'when the skier bent their knees on it',
  'on the first jump with skis',
  'on the second or third jump',
  'on a jump without skis',
  'under no load at all',
];

/** How the fracture looked, in words: clean and sudden ones spread easily. */
export function fractureWords(f?: FractureCharacter): string | undefined {
  if (!f) return undefined;
  if (f.type === 'SP' || f.type === 'SC' || f.quality === 'Q1')
    return 'a clean, sudden break: a crack could spread easily';
  if (f.type === 'RP' || f.quality === 'Q2') return 'a smooth break that needed more force';
  if (f.type === 'PC') return 'the weak layer crushed gradually';
  if (f.type === 'BRK' || f.quality === 'Q3') return 'a rough, uneven break: less likely to spread';
  return undefined;
}

const at = (t: StabilityTest) => (t.depthCm != null ? `, ${Math.round(t.depthCm)} cm down` : '');

/** One test in plain language: what happened, how the break looked, the handbook's class. */
export function testText(t: StabilityTest): { text: string; stability?: Stability } {
  let s: string;
  switch (t.kind) {
    case 'ECT':
      s =
        t.result === 'PV'
          ? `A crack spread across the whole column while it was being cut out, before any tapping${at(t)}.`
          : t.result === 'P'
            ? `A crack spread across the whole column${t.taps != null ? ` after ${t.taps} taps` : ''}${at(t)}.`
            : t.result === 'N'
              ? `It cracked${t.taps != null ? ` after ${t.taps} taps` : ''}${at(t)}, but the crack did not spread across the column.`
              : 'No crack in 30 taps.';
      break;
    case 'CT':
      s =
        t.load === 'N'
          ? 'No break in 30 taps.'
          : `It broke ${LOAD_WORDS[t.load]}${t.taps != null ? ` (${t.taps} taps)` : ''}${at(t)}.`;
      break;
    case 'ST':
      s =
        t.load === 'N'
          ? 'Shovel test: no break.'
          : `Shovel test: it broke ${LOAD_WORDS[t.load] || 'when pulled'}${at(t)}.`;
      break;
    case 'LBT':
      s = `Small block test: it broke${at(t)}.`;
      break;
    case 'RB':
      s =
        t.score === 7
          ? 'Rutschblock: the block did not slide.'
          : `Rutschblock: ${t.release === 'part' || t.release === 'edge' ? 'part of the block' : 'the block'} slid ${RB_WORDS[t.score]}${at(t)} (step ${t.score}${t.scoreTo ? `–${t.scoreTo}` : ''} of 7).`;
      break;
    case 'PST':
      s = `Saw test: after sawing ${t.cutCm} of ${t.columnCm} cm along the weak layer${at(t)}, the crack ${t.result === 'End' ? 'ran to the end of the column' : t.result === 'Arr' ? 'stopped before the end' : 'broke up through the slab'}.`;
      break;
    default:
      return { text: 'A test this app cannot read yet.' };
  }
  const f = fractureWords(t.fracture);
  const stability = testStability(t);
  return { text: f ? `${s} ${f[0].toUpperCase()}${f.slice(1)}.` : s, stability };
}

/** The handbook's questions about a weak layer (small block test, p. 36): the more yes, the more worrying. */
export type Lemons = { easy: boolean; thin: boolean; softAbove: boolean; crystals: boolean; shallow: boolean };
export const LEMON_WORDS: Record<keyof Lemons, string> = {
  easy: 'breaks easily and cleanly',
  thin: 'thin (under 3 cm)',
  softAbove: 'soft snow above it',
  crystals: 'big, recognisable crystals',
  shallow: 'within a metre of the surface',
};

export type WeakLayer = {
  index: number;
  layer: SnowLayer;
  tests: StabilityTest[];
  lemons: Lemons;
  score: number;
  stability?: Stability;
};

export type ProfileInsight = {
  headline: string;
  weak: WeakLayer[];
  notes: string[];
  stability?: Stability;
};

/**
 * Which layer a test broke in. Fractures run in weak layers, often right at a boundary, and depths are read off a
 * ruler: among the layer around the depth and its neighbours within 5 cm, a persistent weak layer wins, then the
 * layer just below a boundary, then the layer around the depth.
 */
function layerAt(p: SnowProfile, depthCm: number) {
  const near = p.layers
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => depthCm >= l.topCm - 5 && depthCm < l.topCm + l.thicknessCm + 5);
  const weak = near.find(({ l }) => isPersistentGrain(l.grain));
  if (weak) return weak.i;
  const below = near.find(({ l }) => Math.abs(l.topCm - depthCm) <= 2);
  if (below) return below.i;
  return p.layers.findIndex((l) => depthCm >= l.topCm && depthCm < l.topCm + l.thicknessCm);
}

/** A profile in plain language: its weakest layers with the handbook's questions answered, and what stands out. */
export function profileInsight(p: SnowProfile): ProfileInsight {
  const byLayer = new Map<number, StabilityTest[]>();
  for (const t of p.tests) {
    if (t.depthCm == null || t.kind === 'unknown') continue;
    const i = layerAt(p, t.depthCm);
    if (i >= 0) byLayer.set(i, [...(byLayer.get(i) ?? []), t]);
  }
  const weak: WeakLayer[] = [];
  p.layers.forEach((l, i) => {
    const tests = (byLayer.get(i) ?? []).filter(
      (t) => !(t.kind === 'ECT' && t.result === 'X') && !(t.kind === 'CT' && t.load === 'N'),
    );
    // Surface hoar or facets still on the surface aren't buried weak layers yet (see the notes).
    if (!tests.length && !l.critical && (!isPersistentGrain(l.grain) || l.topCm < 1)) return;
    const above = p.layers[i - 1];
    const lemons: Lemons = {
      easy: tests.some(
        (t) =>
          (t.kind === 'ECT' && (t.result === 'P' || t.result === 'PV')) ||
          ['SP', 'SC'].includes(t.fracture?.type ?? '') ||
          t.fracture?.quality === 'Q1',
      ),
      thin: l.thicknessCm < 3,
      softAbove: !!above?.hardness && Math.max(above.hardness.from.index, above.hardness.to?.index ?? 0) <= 6,
      crystals: isPersistentGrain(l.grain) || (l.grainSizeMm?.avg ?? 0) >= 1.25,
      shallow: l.topCm < 100,
    };
    const stability = tests.map(testStability).reduce<Stability | undefined>(worstStability, undefined);
    weak.push({ index: i, layer: l, tests, lemons, score: Object.values(lemons).filter(Boolean).length, stability });
  });
  const rank = (w: WeakLayer) =>
    w.score * 10 + (w.stability ? 4 - STABILITY_ORDER.indexOf(w.stability) : 0) * 3 + (w.layer.critical ? 2 : 0);
  weak.sort((a, b) => rank(b) - rank(a) || a.layer.topCm - b.layer.topCm);

  const stability = p.tests.map(testStability).reduce<Stability | undefined>(worstStability, undefined);
  const notes: string[] = [];
  // Strong temperature change in the top metre makes facets grow (more than ~10 °C per metre).
  // The surface reading swings with sun and radiation: from 5 cm down only.
  const temps = p.temperatures.filter((t) => t.depthCm >= 5 && t.depthCm <= 100);
  let steep: { g: number; from: number; to: number } | undefined;
  for (let i = 1; i < temps.length; i++) {
    const dz = (temps[i].depthCm - temps[i - 1].depthCm) / 100;
    const g = dz >= 0.05 ? Math.abs(temps[i].c - temps[i - 1].c) / dz : 0;
    if (g > 10 && g > (steep?.g ?? 0)) steep = { g, from: temps[i - 1].depthCm, to: temps[i].depthCm };
  }
  if (steep)
    notes.push(
      `The snow warms by about ${Math.round(steep.g)} °C per metre between ${Math.round(steep.from)} and ${Math.round(steep.to)} cm down: over 10 °C per metre, facets can grow.`,
    );
  if (p.layers.some((l) => l.wetness && ['W', 'V', 'S'].includes(l.wetness.to ?? l.wetness.from)))
    notes.push('Wet snow in the profile: stability tests work poorly in wet snow.');
  const surface = p.layers[0];
  if (surface && surface.topCm < 1 && isPersistentGrain(surface.grain))
    notes.push(`${grainInfo(surface.grain!)!.en} on the surface: a weak layer once new snow buries it.`);
  const crust = (l?: SnowLayer) => !!l && (l.grain?.sub === 'MFcr' || l.grain?.cls === 'IF');
  const byCrust = weak.find((w) => crust(p.layers[w.index - 1]) || crust(p.layers[w.index + 1]));
  if (byCrust)
    notes.push(
      `The weak layer (${Math.round(byCrust.layer.topCm)}–${Math.round(byCrust.layer.topCm + byCrust.layer.thicknessCm)} cm) lies ${crust(p.layers[byCrust.index + 1]) ? 'on' : 'under'} a crust: weak layers often form against crusts.`,
    );

  const w = weak[0];
  let headline: string;
  if (!w)
    headline = p.tests.length
      ? 'No weak layer stood out: the tests found nothing that broke easily.'
      : 'No persistent weak layer recorded, and no tests.';
  else {
    const g = w.layer.grain && grainInfo(w.layer.grain);
    const ect = w.tests.filter((x) => x.kind === 'ECT');
    const how = ect.some((x) => x.result === 'P' || x.result === 'PV')
      ? 'a crack spread across the test column'
      : ect.some((x) => x.result === 'N')
        ? 'a crack started there but did not spread'
        : w.tests.length
          ? 'tests broke there'
          : '';
    // Where the tests broke, if they did: the layer's top is only where it starts.
    const depth = Math.round(w.tests.find((x) => x.depthCm != null)?.depthCm ?? w.layer.topCm);
    const what = isPersistentGrain(w.layer.grain)
      ? `Weak layer of ${g!.en.toLowerCase()} ${depth} cm down`
      : `Break ${depth} cm down, at ${g ? g.en.toLowerCase() : 'a layer'}`;
    headline = `${what}${how ? `; ${how}` : ''}${w.stability ? ` (${STABILITY_WORDS[w.stability]} stability)` : ''}.`;
  }
  return { headline, weak, notes, stability };
}
