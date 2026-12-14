// SLF's avalanche bulletin for Switzerland (WSL Institute for Snow and Avalanche Research SLF), as CAAML v6 JSON:
//
//   https://aws.slf.ch/api/bulletin/caaml/<lang>/json     the current bulletin: one entry per micro-region
//
// Updated at 17:00 (valid to 17:00 the next day) and at 08:00. Each entry has danger ratings (several when the
// danger differs by height or time of day: we show the highest), avalanche problems with aspects and a height
// band, and texts. The micro-regions' shapes are not in the bulletin: they come from the EAWS region files (CC0),
//
//   https://regions.avalanches.org/micro-regions/CH_micro-regions.geojson.json
//
// matched by id (CH-1232). Texts are SLF's own, in the language asked for; never translated here.
import type { AvalancheForecast, AvalancheForecastSource, AvalancheProblem, Aspect, BBox, ElevationBand, ForecastRegion } from '@whitelark/core';
import { getJson } from '../common/http';

const BULLETIN = 'https://aws.slf.ch/api/bulletin/caaml';
const REGIONS = 'https://regions.avalanches.org/micro-regions/CH_micro-regions.geojson.json';

/** CAAML's problem types (EAWS) → our slugs; the label is SLF's own words. */
const PROBLEM_TYPES: Record<string, { type: string; label: string }> = {
  new_snow: { type: 'new-snow', label: 'New snow' },
  wind_slab: { type: 'wind-slab', label: 'Wind slab' },
  persistent_weak_layers: { type: 'persistent-slab', label: 'Persistent weak layers' },
  wet_snow: { type: 'wet-snow', label: 'Wet snow' },
  gliding_snow: { type: 'glide', label: 'Gliding snow' },
  cornices: { type: 'cornices', label: 'Cornices' },
};
/** EAWS danger levels by name; no_snow and no_rating are 0 (not assessed). */
const LEVEL: Record<string, number> = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 };
const ASPECTS = new Set<Aspect>(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);

export type CaamlBound = { lowerBound?: string; upperBound?: string };
export type CaamlProblem = {
  problemType: string; aspects?: string[]; elevation?: CaamlBound; comment?: string;
  dangerRatingValue?: string; validTimePeriod?: string;
};
export type CaamlBulletin = {
  bulletinID: string;
  lang?: string;
  publicationTime?: string;
  validTime: { startTime: string; endTime: string };
  regions: { regionID: string; name: string }[];
  dangerRatings?: { mainValue: string; elevation?: CaamlBound; validTimePeriod?: string }[];
  avalancheProblems?: CaamlProblem[];
  snowpackStructure?: { comment?: string };
};
export type CaamlDocument = { bulletins: CaamlBulletin[] };
export type EawsRegions = {
  features: { properties: { id: string; start_date?: string; end_date?: string }; geometry: { type: string; coordinates: unknown } }[];
};

/** A height bound in metres; 'treeline' and other words have no number, so no bound. */
const metres = (s?: string) => (s && /^\d+$/.test(s.trim()) ? Number(s) : undefined);

export function band(e?: CaamlBound): ElevationBand {
  const lower = metres(e?.lowerBound), upper = metres(e?.upperBound);
  if (lower != null && upper != null) return { kind: 'between', lower, upper };
  if (lower != null) return { kind: 'above', m: lower };
  if (upper != null) return { kind: 'below', m: upper };
  return { kind: 'all' };
}

/** HTML line breaks and tags out, spaces tidied: plain text as SLF wrote it. */
const plain = (s?: string) => (s ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n\s*/g, '\n').trim();

export function problemFromCaaml(p: CaamlProblem): AvalancheProblem {
  const known = PROBLEM_TYPES[p.problemType];
  return {
    type: known?.type ?? `eaws-${p.problemType}`,
    label: known?.label ?? p.problemType.replace(/_/g, ' '),
    aspects: (p.aspects ?? []).filter((a): a is Aspect => ASPECTS.has(a as Aspect)),
    elevation: band(p.elevation),
  };
}

/** One forecast per region of each bulletin (SLF gives one region per bulletin; CAAML allows several). */
export function forecastsFromCaaml(doc: CaamlDocument, fetchedAt: string, source = 'slf'): AvalancheForecast[] {
  return doc.bulletins.flatMap((b) => {
    const dangerLevel = Math.max(0, ...(b.dangerRatings ?? []).map((d) => LEVEL[d.mainValue] ?? 0));
    const problems = (b.avalancheProblems ?? []).filter((p) => p.problemType !== 'favourable_situation').map(problemFromCaaml);
    // No headline in SLF's bulletins: the first problem's text says what matters most.
    const summary = plain(b.avalancheProblems?.[0]?.comment ?? b.snowpackStructure?.comment);
    return b.regions.map((r) => ({
      source, fetchedAt, regionId: r.regionID, regionName: r.name,
      validFrom: b.validTime.startTime, validTo: b.validTime.endTime, dangerLevel, summary, problems,
    }));
  });
}

/** The outer ring of each region's largest polygon, as [lon, lat]; only regions with a bulletin (a name). */
export function regionsFromEaws(geo: EawsRegions, names: Map<string, string>, bbox: BBox, now = new Date()): ForecastRegion[] {
  const today = now.toISOString().slice(0, 10);
  return geo.features
    .filter((f) => !f.properties.end_date || f.properties.end_date > today)
    .flatMap((f) => {
      const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as [number, number][][][];
      const ring = polys.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
      if (!ring || ring.length < 3) return [];
      const lons = ring.map((q) => q[0]), lats = ring.map((q) => q[1]);
      const inBox = Math.min(...lons) <= bbox.east && Math.max(...lons) >= bbox.west && Math.min(...lats) <= bbox.north && Math.max(...lats) >= bbox.south;
      if (!inBox) return [];
      const id = f.properties.id, name = names.get(id);
      if (!name) return [];
      return [{ id, name, polygon: ring.map(([lon, lat]) => [lon, lat] as [number, number]) }];
    });
}

export class SlfAdapter implements AvalancheForecastSource {
  readonly id = 'slf';
  constructor(private lang: 'en' | 'de' | 'fr' | 'it' = 'en') {}

  private bulletin() {
    return getJson<CaamlDocument>(`${BULLETIN}/${this.lang}/json`);
  }

  async regions(bbox: BBox): Promise<ForecastRegion[]> {
    const [geo, doc] = await Promise.all([getJson<EawsRegions>(REGIONS), this.bulletin().catch(() => ({ bulletins: [] }))]);
    const names = new Map(doc.bulletins.flatMap((b) => b.regions.map((r) => [r.regionID, r.name] as const)));
    return regionsFromEaws(geo, names, bbox);
  }

  /** The current bulletin only: SLF's archive is not needed for the core file's days. */
  async forecasts(regionIds: string[], from: Date, to: Date): Promise<AvalancheForecast[]> {
    const wanted = new Set(regionIds);
    const all = forecastsFromCaaml(await this.bulletin(), new Date().toISOString(), this.id);
    return all.filter((f) => wanted.has(f.regionId) && Date.parse(f.validTo) > from.getTime() && Date.parse(f.validFrom) < to.getTime());
  }
}
