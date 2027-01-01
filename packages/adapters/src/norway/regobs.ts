// Adapter: regObs snow observations → ObservationSource. Maps each registration's parts (danger signs, avalanche
// activity, avalanches, the observer's assessment and problems, weather, snow surface, snow profile and tests,
// photos) onto the domain model. Codes and notation go through core's source-neutral parsers; Regobs' depths are in
// metres. Free text (comments) stays in the observer's language.
import {
  parseFracture,
  parseGrain,
  parseHardness,
  parseTest,
  parseWetness,
  type AvalancheProblem,
  type BBox,
  type Observation,
  type ObservationDetail,
  type ObservationSource,
  type SnowLayer,
  type SnowProfile,
  type StabilityTest,
  type Wetness,
} from '@whitelark/core';
import { getJson } from '../common/http';
import { nveAspects, nveBand } from './nve';

type Name = string | null | undefined;
type Num = number | null | undefined;

type RegobsLayer = {
  DepthTop: Num;
  Thickness: Num;
  GrainFormPrimaryTName: Name;
  GrainFormSecondaryTName: Name;
  GrainSizeAvg: Num;
  GrainSizeAvgMax: Num;
  HardnessTName: Name;
  HardnessBottomTName: Name;
  WetnessTName: Name;
  CriticalLayerTName: Name;
  Comment: Name;
};
type RegobsTest = {
  PropagationName: Name;
  TapsFracture: Num;
  TapsFullPropagation: Num;
  FractureDepth: Num;
  ComprTestFractureName: Name;
  PstX: Num;
  PstY: Num;
  RbRelease: Name;
  StabilityEvalName: Name;
  Comment: Name;
  IncludeInSnowProfile?: boolean | null;
};
type RegobsProblem = {
  AvalancheExtTID: Num;
  AvalancheExtName: Name;
  AvalCauseTID: Num;
  AvalCauseName: Name;
  AvalCauseDepthName: Name;
  AvalTriggerSimpleName: Name;
  AvalProbabilityName: Name;
  DestructiveSizeName: Name;
  AvalPropagationName: Name;
  ValidExposition: Name;
  ExposedHeight1: Num;
  ExposedHeight2: Num;
  ExposedHeightComboTID: Num;
  AvalCauseAttributeLightTID: Num;
  AvalCauseAttributeThinTID: Num;
  AvalCauseAttributeSoftTID: Num;
  AvalCauseAttributeCrystalTID: Num;
  Comment: Name;
};
type Facts = { title: string; value: string }[];

type RegobsRegistration = {
  RegId: number;
  DtObsTime?: string;
  DtRegTime: string;
  Observer?: { NickName?: string };
  ObsLocation: { Latitude: number; Longitude: number; Height?: number; Title?: string };
  Summaries?: { RegistrationTID?: number; RegistrationName: string; AdaptiveElements?: { facts?: Facts }[] }[];
  DangerObs?: { DangerSignName: Name; Comment: Name }[];
  AvalancheActivityObs2?: {
    EstimatedNumName: Name;
    EstimatedNumTID: Num;
    AvalancheExtName: Name;
    DestructiveSizeName: Name;
    AvalTriggerSimpleName: Name;
    ValidExposition: Name;
    ExposedHeight1: Num;
    ExposedHeight2: Num;
    ExposedHeightComboTID: Num;
    DtStart: Name;
    DtEnd: Name;
    Comment: Name;
  }[];
  AvalancheObs?: {
    DtAvalancheTime: Name;
    StartLat: Num;
    StartLong: Num;
    StopLat: Num;
    StopLong: Num;
    HeightStartZone: Num;
    HeightStopZone: Num;
    ValidExposition: Name;
    AvalancheName: Name;
    AvalancheTriggerName: Name;
    DestructiveSizeName: Name;
    TerrainStartZoneName: Name;
    Comment: Name;
  } | null;
  AvalancheEvaluation3?: {
    AvalancheDangerName: Name;
    ForecastCorrectTID: Num;
    ForecastComment: Name;
    AvalancheEvaluation: Name;
    AvalancheDevelopment: Name;
  } | null;
  AvalancheEvalProblem2?: RegobsProblem[];
  WeatherObservation?: {
    PrecipitationName: Name;
    WindSpeed: Num;
    WindDirection: Num;
    AirTemperature: Num;
    CloudCover: Num;
    Comment: Name;
  } | null;
  // Depths in metres (0.05 is shown by Regobs as "5 cm").
  SnowSurfaceObservation?: {
    SnowSurfaceName: Name;
    SnowDriftName: Name;
    SurfaceWaterContentName: Name;
    NewSnowDepth24: Num;
    SnowDepth: Num;
    NewSnowLine: Num;
    SnowLine: Num;
    SkiConditionsName: Name;
    Comment: Name;
  } | null;
  SnowProfile2?: {
    TotalDepth: Num;
    IsProfileToGround?: boolean | null;
    Exposition: Num;
    SlopeAngle: Num;
    Comment: Name;
    StratProfile?: { Layers?: RegobsLayer[] } | null;
    SnowTemp?: { Layers?: { Depth: Num; SnowTemp: Num }[] } | null;
    SnowDensity?: { Layers?: { Depth: Num; Thickness: Num; Density: Num }[] }[] | null;
  } | null;
  CompressionTest?: RegobsTest[];
  GeneralObservation?: { ObsComment: Name; ObsHeader: Name } | null;
  Incident?: unknown;
  Attachments?: {
    UrlFormats?: { Thumbnail?: string; Large?: string };
    Url?: string;
    Photographer: Name;
    Copyright: Name;
    Comment: Name;
  }[];
};

const present = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v != null);

function kinds(r: RegobsRegistration): string[] {
  const k: string[] = [];
  if (present(r.Incident)) k.push('incident');
  if (present(r.AvalancheObs) || (r.AvalancheActivityObs2 ?? []).some((a) => a.EstimatedNumTID !== 1))
    k.push('avalanche');
  if (present(r.DangerObs)) k.push('danger-sign');
  if (present(r.SnowProfile2) || present(r.CompressionTest)) k.push('snow-profile');
  if (present(r.AvalancheEvaluation3) || present(r.AvalancheEvalProblem2)) k.push('assessment');
  if (present(r.WeatherObservation)) k.push('weather');
  if (present(r.SnowSurfaceObservation)) k.push('snow-surface');
  return k.length ? k : ['other'];
}

function summary(r: RegobsRegistration): string {
  return (r.Summaries ?? [])
    .map((s) => {
      const facts = (s.AdaptiveElements ?? []).flatMap((e) => e.facts ?? []);
      return `${s.RegistrationName}: ${facts.map((f) => `${f.title}: ${f.value}`).join('; ')}`;
    })
    .join('\n');
}

/** A label, or nothing for Regobs' placeholders. */
const label = (s: Name) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return !t || /^(not (given|observed|specified)|unknown|n\/a|ikke (gitt|angitt|observert)|ukjent)$/i.test(t)
    ? undefined
    : t;
};
const text = (s: Name) => (s ?? '').trim() || undefined;
const num = (v: Num) => (v == null || !Number.isFinite(v) ? undefined : v);
/** Metres → centimetres, rounded to the millimetre. */
const cm = (m: Num) => (num(m) == null ? undefined : Math.round(m! * 1000) / 10);
/** Regobs' grain size → mm. */
const mm = (v: Num) => Math.round(v! * 100 * 100) / 100;
/** "1 - Small", "2 Moderate" → 1, 2. */
const leadingNumber = (s: Name) => {
  const m = /^\s*(\d)/.exec(s ?? '');
  return m ? +m[1] : undefined;
};
/** Drop undefined fields, so the core file stays small. */
function compact<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}
const nonEmpty = <T>(a: T[]) => (a.length ? a : undefined);

const WETNESS_NAMES: Record<string, Wetness> = { dry: 'D', moist: 'M', wet: 'W', 'very wet': 'V', slush: 'S' };

function layer(l: RegobsLayer): SnowLayer {
  const crit = label(l.CriticalLayerTName);
  return compact({
    topCm: cm(l.DepthTop) ?? 0,
    thicknessCm: cm(l.Thickness) ?? 0,
    grain: parseGrain(l.GrainFormPrimaryTName),
    grain2: parseGrain(l.GrainFormSecondaryTName),
    // Grain size is stored in hundredths of the mm value (0.005 = 0.5 mm), whatever the API's docs suggest: read as
    // metres, rounded grains would be 5 mm and surface hoar 10 cm.
    grainSizeMm:
      num(l.GrainSizeAvg) != null
        ? compact({ avg: mm(l.GrainSizeAvg), max: num(l.GrainSizeAvgMax) != null ? mm(l.GrainSizeAvgMax) : undefined })
        : undefined,
    hardness:
      parseHardness(l.HardnessTName) &&
      (() => {
        const top = parseHardness(l.HardnessTName)!,
          bottom = parseHardness(l.HardnessBottomTName);
        return bottom && !top.to ? { from: top.from, to: bottom.from } : top;
      })(),
    wetness: parseWetness(l.WetnessTName),
    critical: !crit
      ? undefined
      : /hele|whole/i.test(crit)
        ? 'whole'
        : /øvre|upper|top/i.test(crit)
          ? 'upper'
          : /nedre|lower|bottom/i.test(crit)
            ? 'lower'
            : 'whole',
    comment: text(l.Comment),
  } as SnowLayer);
}

/**
 * A test from its structured fields, written out as notation and parsed like any other; the summary's notation
 * (`fallback`) when the fields don't say enough.
 */
function stabilityTest(t: RegobsTest, fallback?: string): StabilityTest | undefined {
  const name = label(t.PropagationName)?.toUpperCase().replace(/\s+/g, '') ?? '';
  const depth = cm(t.FractureDepth);
  let notation = '';
  if (num(t.PstX) != null && num(t.PstY) != null)
    notation = `PST ${t.PstX}/${t.PstY} ${/ARR/.test(name) ? 'Arr' : /SF/.test(name) ? 'SF' : 'End'}`;
  else if (name)
    notation = `${name}${/^(ECTP|ECTN|CT|CTE|CTM|CTH)$/.test(name) && num(t.TapsFracture) != null ? t.TapsFracture : ''}${/^RB/.test(name) && t.RbRelease ? ` (${t.RbRelease})` : ''}`;
  let test = notation ? parseTest(notation) : undefined;
  if (!test || test.kind === 'unknown') test = parseTest(fallback) ?? test;
  if (!test) return undefined;
  const rating = label(t.StabilityEvalName)?.toLowerCase();
  return compact({
    ...test,
    raw: test.raw && fallback && parseTest(fallback)?.kind === test.kind ? fallback : test.raw,
    depthCm: depth ?? test.depthCm,
    fracture: parseFracture(t.ComprTestFractureName) ?? test.fracture,
    ...(test.kind === 'ECT' && num(t.TapsFullPropagation) != null ? { tapsPropagation: t.TapsFullPropagation! } : {}),
    observerRating: rating === 'good' || rating === 'medium' || rating === 'poor' ? rating : undefined,
    comment: text(t.Comment),
  } as StabilityTest);
}

/** The notation strings of a registration's tests, in order, from its summaries. */
const testNotations = (r: RegobsRegistration) =>
  (r.Summaries ?? [])
    .flatMap((s) => (s.AdaptiveElements ?? []).flatMap((e) => e.facts ?? []))
    .filter((f) => f.title === 'Test')
    .map((f) => f.value);

/** Problem slug from the avalanche type and the weak layer's cause, matching the forecasts' types. */
function problemType(p: RegobsProblem): string {
  const ext = p.AvalancheExtTID ?? 0,
    cause = p.AvalCauseTID ?? 0;
  if (ext === 10) return 'dry-loose';
  if (ext === 15) return 'wet-loose';
  if (ext === 25) return 'wet-slab';
  if (ext === 27 || ext === 30) return 'glide';
  if (ext === 20) {
    if (cause === 10) return 'new-snow-slab';
    if (cause === 15) return 'wind-slab';
    if ([11, 13, 14, 16, 18, 19].includes(cause)) return 'persistent-slab';
    return 'dry-slab';
  }
  return 'unknown';
}

function problem(p: RegobsProblem): NonNullable<ObservationDetail['problems']>[number] {
  const yes = (v: Num) => (v ? true : undefined);
  const lemons = compact({
    easy: yes(p.AvalCauseAttributeLightTID),
    thin: yes(p.AvalCauseAttributeThinTID),
    soft: yes(p.AvalCauseAttributeSoftTID),
    crystal: yes(p.AvalCauseAttributeCrystalTID),
  });
  return compact({
    type: problemType(p),
    label: label(p.AvalCauseName) ?? label(p.AvalancheExtName) ?? 'Avalanche problem',
    aspects: nveAspects(p.ValidExposition),
    elevation: nveBand(p.ExposedHeightComboTID, p.ExposedHeight1, p.ExposedHeight2),
    trigger: label(p.AvalTriggerSimpleName),
    probability: label(p.AvalProbabilityName),
    size: label(p.DestructiveSizeName),
    cause: label(p.AvalCauseName),
    depth: label(p.AvalCauseDepthName),
    lemons: Object.keys(lemons).length ? lemons : undefined,
    comment: text(p.Comment),
  } as AvalancheProblem & { depth?: string });
}

function profile(r: RegobsRegistration, tests: StabilityTest[]): SnowProfile | undefined {
  const p = r.SnowProfile2;
  if (!p) return undefined;
  return compact({
    totalCm: cm(p.TotalDepth),
    toGround: p.IsProfileToGround ?? undefined,
    aspectDeg: num(p.Exposition),
    slopeDeg: num(p.SlopeAngle),
    layers: (p.StratProfile?.Layers ?? []).map(layer).sort((a, b) => a.topCm - b.topCm),
    temperatures: (p.SnowTemp?.Layers ?? [])
      .filter((t) => num(t.Depth) != null && num(t.SnowTemp) != null)
      .map((t) => ({ depthCm: cm(t.Depth)!, c: t.SnowTemp! }))
      .sort((a, b) => a.depthCm - b.depthCm),
    densities: (p.SnowDensity ?? [])
      .flatMap((d) => d.Layers ?? [])
      .filter((d) => num(d.Density) != null)
      .map((d) => ({ topCm: cm(d.Depth) ?? 0, thicknessCm: cm(d.Thickness) ?? 0, kgm3: d.Density! })),
    tests,
    comment: text(p.Comment),
  } as SnowProfile);
}

export function regobsDetail(r: RegobsRegistration): ObservationDetail {
  const notations = testNotations(r);
  const tests = (r.CompressionTest ?? [])
    .map((t, i) => ({ t, test: stabilityTest(t, notations[i]) }))
    .filter((x) => x.test);
  const inProfile = tests.filter((x) => x.t.IncludeInSnowProfile !== false || !r.SnowProfile2).map((x) => x.test!);
  const loose = tests.filter((x) => x.t.IncludeInSnowProfile === false && r.SnowProfile2).map((x) => x.test!);
  const a = r.AvalancheObs,
    e = r.AvalancheEvaluation3,
    w = r.WeatherObservation,
    s = r.SnowSurfaceObservation;
  const surfaceWet = WETNESS_NAMES[label(s?.SurfaceWaterContentName)?.toLowerCase() ?? ''];
  return compact({
    dangerSigns: nonEmpty(
      (r.DangerObs ?? []).flatMap((d) =>
        label(d.DangerSignName) ? [compact({ sign: label(d.DangerSignName)!, comment: text(d.Comment) })] : [],
      ),
    ),
    activity: nonEmpty(
      (r.AvalancheActivityObs2 ?? []).map((x) =>
        compact({
          count: label(x.EstimatedNumName) ?? 'Not given',
          type: label(x.AvalancheExtName),
          size: leadingNumber(x.DestructiveSizeName),
          trigger: label(x.AvalTriggerSimpleName),
          aspects: nveAspects(x.ValidExposition),
          elevation: x.ExposedHeightComboTID
            ? nveBand(x.ExposedHeightComboTID, x.ExposedHeight1, x.ExposedHeight2)
            : undefined,
          from: text(x.DtStart),
          to: text(x.DtEnd),
          comment: text(x.Comment),
        }),
      ),
    ),
    avalanches: a
      ? [
          compact({
            time: text(a.DtAvalancheTime),
            start:
              num(a.StartLat) != null && num(a.StartLong) != null ? { lat: a.StartLat!, lon: a.StartLong! } : undefined,
            stop: num(a.StopLat) != null && num(a.StopLong) != null ? { lat: a.StopLat!, lon: a.StopLong! } : undefined,
            startM: num(a.HeightStartZone),
            stopM: num(a.HeightStopZone),
            aspects: nveAspects(a.ValidExposition),
            type: label(a.AvalancheName),
            trigger: label(a.AvalancheTriggerName),
            size: leadingNumber(a.DestructiveSizeName),
            terrain: label(a.TerrainStartZoneName),
            comment: text(a.Comment),
          }),
        ]
      : undefined,
    assessment: e
      ? compact({
          danger: leadingNumber(e.AvalancheDangerName),
          forecastRight: e.ForecastCorrectTID ? e.ForecastCorrectTID === 1 : undefined,
          comment:
            [text(e.AvalancheEvaluation), text(e.AvalancheDevelopment), text(e.ForecastComment)]
              .filter(Boolean)
              .join('\n\n') || undefined,
        })
      : undefined,
    problems: nonEmpty((r.AvalancheEvalProblem2 ?? []).map(problem)),
    weather: w
      ? compact({
          precipitation: label(w.PrecipitationName),
          windMs: num(w.WindSpeed),
          windFromDeg: num(w.WindDirection),
          airC: num(w.AirTemperature),
          cloudPct: num(w.CloudCover),
          comment: text(w.Comment),
        })
      : undefined,
    surface: s
      ? compact({
          type: label(s.SnowSurfaceName),
          drift: label(s.SnowDriftName),
          wetness: surfaceWet ? { from: surfaceWet } : undefined,
          newSnowCm: cm(s.NewSnowDepth24),
          snowDepthCm: cm(s.SnowDepth),
          snowLineM: num(s.SnowLine) ?? num(s.NewSnowLine),
          skiing: label(s.SkiConditionsName),
          comment: text(s.Comment),
        })
      : undefined,
    profile: profile(r, inProfile),
    tests: nonEmpty(r.SnowProfile2 ? loose : inProfile),
    photos: nonEmpty(
      (r.Attachments ?? []).flatMap((p) => {
        const large = p.UrlFormats?.Large ?? p.Url;
        return large
          ? [
              compact({
                thumb: p.UrlFormats?.Thumbnail ?? large,
                large,
                credit: text(p.Photographer) ?? text(p.Copyright),
                caption: text(p.Comment),
              }),
            ]
          : [];
      }),
    ),
    comment:
      [text(r.GeneralObservation?.ObsHeader), text(r.GeneralObservation?.ObsComment)].filter(Boolean).join('\n') ||
      undefined,
  } as ObservationDetail);
}

export function regobsObservation(r: RegobsRegistration, source: string, fetchedAt: string): Observation {
  return compact({
    source,
    fetchedAt,
    id: String(r.RegId),
    time: r.DtObsTime ?? r.DtRegTime,
    position: { lat: r.ObsLocation.Latitude, lon: r.ObsLocation.Longitude },
    elevation: r.ObsLocation.Height ?? undefined,
    kinds: kinds(r),
    title: r.ObsLocation.Title ?? 'Observation',
    summary: summary(r),
    observer: r.Observer?.NickName,
    url: `https://www.regobs.no/registration/${r.RegId}`,
    detail: regobsDetail(r),
  });
}

export type { RegobsRegistration };

export class RegobsAdapter implements ObservationSource {
  readonly id = 'regobs';
  constructor(
    private maxRecords = 200,
    private langKey = 2 /* English */,
  ) {}

  async search(bbox: BBox, since: Date): Promise<Observation[]> {
    const fetchedAt = new Date().toISOString();
    const regs = await getJson<RegobsRegistration[]>('https://api.regobs.no/v5/Search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        LangKey: this.langKey,
        NumberOfRecords: this.maxRecords,
        SelectedGeoHazards: [10], // snow
        FromDtObsTime: since.toISOString(),
        Extent: {
          TopLeft: { Latitude: bbox.north, Longitude: bbox.west },
          BottomRight: { Latitude: bbox.south, Longitude: bbox.east },
        },
      }),
    });
    return regs.map((r) => regobsObservation(r, this.id, fetchedAt));
  }
}
