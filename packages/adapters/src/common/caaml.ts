// CAAML v6 JSON, the EAWS bulletin format: danger ratings, avalanche problems with aspects and a height band, and
// texts, per bulletin, each bulletin for one or more micro-regions. Read the same way for SLF (switzerland/slf.ts) and
// the Austrian services (austria/eaws.ts). The micro-regions' shapes are not in the bulletins: they come from the
// EAWS region files (regions.avalanches.org, CC0), matched by id (CH-1232, AT-07-14-01). Texts stay in the service's
// words; never translated here.
import {
  simplify,
  type AvalancheForecast,
  type AvalancheProblem,
  type Aspect,
  type BBox,
  type ElevationBand,
  type ForecastRegion,
} from '@whitelark/core';

/** The EAWS region file of a country or a service's area (CH, AT-07, IT-32-BZ). */
export const eawsRegionsUrl = (id: string) =>
  `https://regions.avalanches.org/micro-regions/${id}_micro-regions.geojson.json`;

/** CAAML's problem types (EAWS) → our slugs, with EAWS's names for them. */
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
  problemType: string;
  aspects?: string[];
  elevation?: CaamlBound;
  comment?: string;
  dangerRatingValue?: string;
  validTimePeriod?: string;
};
export type CaamlBulletin = {
  bulletinID: string;
  lang?: string;
  publicationTime?: string;
  validTime: { startTime: string; endTime: string };
  regions: { regionID: string; name: string }[];
  dangerRatings?: { mainValue: string; elevation?: CaamlBound; validTimePeriod?: string }[];
  avalancheProblems?: CaamlProblem[];
  avalancheActivity?: { highlights?: string; comment?: string };
  snowpackStructure?: { comment?: string };
};
export type CaamlDocument = { bulletins: CaamlBulletin[] };
export type EawsRegions = {
  features: {
    properties: { id: string; start_date?: string; end_date?: string };
    geometry: { type: string; coordinates: unknown };
  }[];
};

/** A height bound in metres; 'treeline' and other words have no number, so no bound. */
const metres = (s?: string) => (s && /^\d+$/.test(s.trim()) ? Number(s) : undefined);

export function band(e?: CaamlBound): ElevationBand {
  const lower = metres(e?.lowerBound),
    upper = metres(e?.upperBound);
  if (lower != null && upper != null) return { kind: 'between', lower, upper };
  if (lower != null) return { kind: 'above', m: lower };
  if (upper != null) return { kind: 'below', m: upper };
  return { kind: 'all' };
}

/** HTML line breaks and tags out, spaces tidied: plain text as the service wrote it. */
const plain = (s?: string) =>
  (s ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n\s*/g, '\n')
    .trim();

export function problemFromCaaml(p: CaamlProblem): AvalancheProblem {
  const known = PROBLEM_TYPES[p.problemType];
  return {
    type: known?.type ?? `eaws-${p.problemType}`,
    label: known?.label ?? p.problemType.replace(/_/g, ' '),
    aspects: (p.aspects ?? []).filter((a): a is Aspect => ASPECTS.has(a as Aspect)),
    elevation: band(p.elevation),
  };
}

/** One forecast per region of each bulletin (SLF gives one region per bulletin; others several). */
export function forecastsFromCaaml(doc: CaamlDocument, fetchedAt: string, source: string): AvalancheForecast[] {
  return doc.bulletins.flatMap((b) => {
    const dangerLevel = Math.max(0, ...(b.dangerRatings ?? []).map((d) => LEVEL[d.mainValue] ?? 0));
    const problems = (b.avalancheProblems ?? [])
      .filter((p) => p.problemType !== 'favourable_situation')
      .map(problemFromCaaml)
      // A day split in two (earlier, later: the Euregio when the danger rises) repeats the same problems: once each.
      .filter((p, i, all) => all.findIndex((q) => JSON.stringify(q) === JSON.stringify(p)) === i);
    // The headline where there is one (the Austrian services); SLF has none: its first problem's text says what
    // matters most.
    const summary = plain(
      b.avalancheActivity?.highlights || b.avalancheProblems?.[0]?.comment || b.snowpackStructure?.comment,
    );
    return b.regions.map((r) => ({
      source,
      fetchedAt,
      regionId: r.regionID,
      regionName: r.name,
      validFrom: b.validTime.startTime,
      validTo: b.validTime.endTime,
      dangerLevel,
      summary,
      problems,
    }));
  });
}

/**
 * A region's ring simplified to about 15 m and rounded to about 10 m: the Austrian services' shapes are so fine that
 * Austria's core file was 400 KB gzipped (about 105 KB after). Region edges follow ridges: 15 m changes nothing seen.
 */
function slim(ring: [number, number][]): [number, number][] {
  const pts = ring.map(([lon, lat]) => ({ lat, lon }));
  // Douglas–Peucker needs two different ends; a ring's are the same: simplified as two halves.
  const mid = pts.length >> 1,
    open = (a: typeof pts) => simplify(a, 15, Infinity);
  const out = [...open(pts.slice(0, mid + 1)), ...open(pts.slice(mid)).slice(1)];
  return out.map((p) => [Math.round(p.lon * 1e4) / 1e4, Math.round(p.lat * 1e4) / 1e4]);
}

/** The outer ring of each region's largest polygon, as [lon, lat]; only regions with a bulletin (a name). */
export function regionsFromEaws(
  geo: EawsRegions,
  names: Map<string, string>,
  bbox: BBox,
  now = new Date(),
): ForecastRegion[] {
  const today = now.toISOString().slice(0, 10);
  return geo.features
    .filter((f) => !f.properties.end_date || f.properties.end_date > today)
    .flatMap((f) => {
      const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as [
        number,
        number,
      ][][][];
      const ring = polys.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
      if (!ring || ring.length < 3) return [];
      const lons = ring.map((q) => q[0]),
        lats = ring.map((q) => q[1]);
      const inBox =
        Math.min(...lons) <= bbox.east &&
        Math.max(...lons) >= bbox.west &&
        Math.min(...lats) <= bbox.north &&
        Math.max(...lats) >= bbox.south;
      if (!inBox) return [];
      const id = f.properties.id,
        name = names.get(id);
      if (!name) return [];
      return [{ id, name, polygon: slim(ring) }];
    });
}
