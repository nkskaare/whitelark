// Norway's protected areas where people may not go, all or part of the year ("ferdselsforbud"): Miljødirektoratet's
// "Restriksjonsområder - Naturvern", an ArcGIS service, open, no key, NLOD 2.0. Mostly bird reserves, by the coast and at
// wetlands. Its other layers are about aircraft.
import type { BBox, ClosedAnswer, ClosedArea, ClosedSource, ClosedSeason } from '@whitelark/core';
import { polygonsOf, type PolygonFeature } from '../common/geojson';
import { LiveSourceError, USER_AGENT } from '../common/http';

const LAYER = 'https://kart.miljodirektoratet.no/arcgis/rest/services/vern_restriksjonsomrader/MapServer/0';
const FIELDS = 'vernRestriksjonId,navn,restriksjonerBeskrivelse,faktaark';

export type NorwegianRestriction = PolygonFeature<{
  vernRestriksjonId: string;
  navn: string;
  restriksjonerBeskrivelse: string;
  faktaark: string | null;
}>;

/**
 * The bans on going there, out of a text with all of the area's: "Ferdselsforbud (1.5-1.8): Unntatt merka sti,
 * Landingsforbud (1.1-31.12), …".
 */
const BAN =
  /Ferdselsforbud \((\d+)\.(\d+)-(\d+)\.(\d+)\)(?::\s*([\s\S]*?))?(?=[\s,]*(?:Ferdselsforbud \(|Landingsforbud \(|Lavflyving forbudt|$))/g;

export function closedFromNorway(f: NorwegianRestriction): ClosedArea | undefined {
  const { vernRestriksjonId: id, navn, restriksjonerBeskrivelse: text, faktaark } = f.properties;
  const shape = polygonsOf(f.geometry);
  if (!id || !shape.length) return undefined;
  const seasons: ClosedSeason[] = [],
    rules = new Set<string>();
  for (const [, d0, m0, d1, m1, rule] of (text ?? '').matchAll(BAN)) {
    seasons.push({ from: [+m0, +d0], to: [+m1, +d1] });
    if (rule?.trim()) rules.add(rule.replace(/\s+/g, ' ').trim());
  }
  return {
    id: `norway-closed:${id}`,
    name: navn,
    binding: true,
    seasons,
    ...(rules.size ? { rule: [...rules].join(' ') } : {}),
    ...(faktaark?.startsWith('https://') ? { url: faktaark } : {}),
    shape,
  };
}

export class NorwayRestrictions implements ClosedSource {
  readonly id = 'norway-closed';
  constructor(private readonly userAgent = USER_AGENT) {}

  async inBox({ box, signal }: { box: BBox; signal?: AbortSignal }): Promise<ClosedAnswer> {
    const q = new URLSearchParams({
      geometry: [box.west, box.south, box.east, box.north].join(','),
      geometryType: 'esriGeometryEnvelope',
      inSR: '4326',
      outSR: '4326',
      outFields: FIELDS,
      geometryPrecision: '5',
      f: 'geojson',
    });
    const res = await fetch(`${LAYER}/query?${q}`, { signal, headers: { 'User-Agent': this.userAgent } });
    if (!res.ok) throw new LiveSourceError(res.status, `miljodirektoratet.no: ${res.status}`);
    // ArcGIS answers 200 with an `error` when it fails.
    const { features } = (await res.json()) as { features?: NorwegianRestriction[] };
    if (!features) throw new LiveSourceError(502, 'miljodirektoratet.no: no features in the answer');
    return { areas: features.flatMap((f) => closedFromNorway(f) ?? []), ways: [] };
  }
}
