// Adapter: NVE Varsom avalanche forecasts → AvalancheForecastSource.
import {
  ASPECTS,
  type AvalancheForecast,
  type AvalancheForecastSource,
  type AvalancheProblem,
  type BBox,
  type ElevationBand,
  type ForecastRegion,
} from '@snowy/core';
import { getJson } from './http';

const BASE = 'https://api01.nve.no/hydrology/forecast/avalanche/v6.3.0/api';

// Varsom AvalancheProblemTypeId → our slug.
const PROBLEM_TYPES: Record<number, string> = {
  3: 'dry-loose',
  7: 'new-snow-slab',
  10: 'wind-slab',
  30: 'persistent-slab',
  37: 'deep-persistent-slab',
  45: 'wet-loose',
  50: 'wet-slab',
  60: 'glide',
};

type VarsomRegion = { Id: number; Name: string; TypeName: string; Polygon: string[] };
type VarsomProblem = {
  AvalancheProblemTypeId: number;
  AvalancheProblemTypeName: string;
  ValidExpositions: string; // '01111000' = N..NW
  ExposedHeight1: number;
  ExposedHeight2: number;
  ExposedHeightFill: number;
  AvalTriggerSimpleName?: string;
  AvalProbabilityName?: string;
  DestructiveSizeName?: string;
  AvalCauseName?: string;
};
type VarsomWarning = {
  RegionId: number;
  RegionName: string;
  ValidFrom: string;
  ValidTo: string;
  DangerLevel: string;
  MainText: string;
  AvalancheProblems?: VarsomProblem[];
};

// ExposedHeightFill: 1 above H1, 2 below H1, 3 above H1 and below H2 (outside the band),
// 4 between H2 and H1. Verify 3/4 against real forecasts when they show up.
function band(p: VarsomProblem): ElevationBand {
  const lo = Math.min(p.ExposedHeight1, p.ExposedHeight2 || p.ExposedHeight1);
  const hi = Math.max(p.ExposedHeight1, p.ExposedHeight2 || p.ExposedHeight1);
  switch (p.ExposedHeightFill) {
    case 1: return { kind: 'above', m: p.ExposedHeight1 };
    case 2: return { kind: 'below', m: p.ExposedHeight1 };
    case 3: return { kind: 'outside', lower: lo, upper: hi };
    case 4: return { kind: 'between', lower: lo, upper: hi };
    default: return { kind: 'all' };
  }
}

function problem(p: VarsomProblem): AvalancheProblem {
  return {
    type: PROBLEM_TYPES[p.AvalancheProblemTypeId] ?? `varsom-${p.AvalancheProblemTypeId}`,
    label: p.AvalancheProblemTypeName,
    aspects: ASPECTS.filter((_, i) => p.ValidExpositions?.[i] === '1'),
    elevation: band(p),
    trigger: p.AvalTriggerSimpleName,
    probability: p.AvalProbabilityName,
    size: p.DestructiveSizeName,
    cause: p.AvalCauseName,
  };
}

/** "lat,lon lat,lon ..." → [[lon, lat], ...] */
function parseRing(s: string): [number, number][] {
  return s.trim().split(/\s+/).map((pair) => {
    const [lat, lon] = pair.split(',').map(Number);
    return [lon, lat];
  });
}

function ringBBox(ring: [number, number][]): BBox {
  const lons = ring.map((p) => p[0]), lats = ring.map((p) => p[1]);
  return { west: Math.min(...lons), east: Math.max(...lons), south: Math.min(...lats), north: Math.max(...lats) };
}

const intersects = (a: BBox, b: BBox) =>
  a.west <= b.east && a.east >= b.west && a.south <= b.north && a.north >= b.south;

const day = (d: Date) => d.toISOString().slice(0, 10);

export class VarsomAdapter implements AvalancheForecastSource {
  readonly id = 'varsom';
  constructor(private lang: 1 | 2 = 2 /* 1 = Norwegian, 2 = English */) {}

  async regions(bbox: BBox): Promise<ForecastRegion[]> {
    const all = await getJson<VarsomRegion[]>(`${BASE}/Region/`);
    return all
      .filter((r) => r.TypeName === 'A') // A = regions with daily forecasts
      .map((r) => {
        const rings = r.Polygon.map(parseRing).sort((a, b) => b.length - a.length);
        return { id: String(r.Id), name: r.Name, polygon: rings[0] };
      })
      .filter((r) => r.polygon.length > 2 && intersects(ringBBox(r.polygon), bbox));
  }

  async forecasts(regionIds: string[], from: Date, to: Date): Promise<AvalancheForecast[]> {
    const fetchedAt = new Date().toISOString();
    const perRegion = await Promise.all(
      regionIds.map((id) =>
        getJson<VarsomWarning[]>(
          `${BASE}/AvalancheWarningByRegion/Detail/${id}/${this.lang}/${day(from)}/${day(to)}`,
        ),
      ),
    );
    return perRegion.flat().map((w) => ({
      source: this.id,
      fetchedAt,
      regionId: String(w.RegionId),
      regionName: w.RegionName,
      validFrom: w.ValidFrom,
      validTo: w.ValidTo,
      dangerLevel: Number(w.DangerLevel) || 0,
      summary: w.MainText ?? '',
      problems: (w.AvalancheProblems ?? []).map(problem),
    }));
  }
}
