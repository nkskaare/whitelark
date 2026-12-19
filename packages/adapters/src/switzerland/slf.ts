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
// matched by id (CH-1232). Texts are SLF's own, in the language asked for; never translated here. The reading is
// shared with the other CAAML services (common/caaml.ts).
import type { AvalancheForecast, AvalancheForecastSource, BBox, ForecastRegion } from '@whitelark/core';
import {
  eawsRegionsUrl,
  forecastsFromCaaml,
  regionsFromEaws,
  type CaamlDocument,
  type EawsRegions,
} from '../common/caaml';
import { getJson } from '../common/http';

const BULLETIN = 'https://aws.slf.ch/api/bulletin/caaml';
const REGIONS = eawsRegionsUrl('CH');

export class SlfAdapter implements AvalancheForecastSource {
  readonly id = 'slf';
  constructor(private lang: 'en' | 'de' | 'fr' | 'it' = 'en') {}

  private bulletin() {
    return getJson<CaamlDocument>(`${BULLETIN}/${this.lang}/json`);
  }

  async regions(bbox: BBox): Promise<ForecastRegion[]> {
    const [geo, doc] = await Promise.all([
      getJson<EawsRegions>(REGIONS),
      this.bulletin().catch(() => ({ bulletins: [] })),
    ]);
    const names = new Map(doc.bulletins.flatMap((b) => b.regions.map((r) => [r.regionID, r.name] as const)));
    return regionsFromEaws(geo, names, bbox);
  }

  /** The current bulletin only: SLF's archive is not needed for the core file's days. */
  async forecasts(regionIds: string[], from: Date, to: Date): Promise<AvalancheForecast[]> {
    const wanted = new Set(regionIds);
    const all = forecastsFromCaaml(await this.bulletin(), new Date().toISOString(), this.id);
    return all.filter(
      (f) => wanted.has(f.regionId) && Date.parse(f.validTo) > from.getTime() && Date.parse(f.validFrom) < to.getTime(),
    );
  }
}
