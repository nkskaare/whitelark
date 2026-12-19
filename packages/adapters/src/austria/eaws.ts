// The Austrian avalanche warning services' bulletins, as CAAML v6 (common/caaml.ts), from the daily files EAWS's
// members publish on avalanche.report (the Euregio's server, which gathers them for avalanches.org):
//
//   https://static.avalanche.report/eaws_bulletins/<day>/<day>-<service>.json
//
// One file per service and day, the day the bulletin is valid until 17:00 (published at 17:00 the day before, updated
// at 08:00; tomorrow's file is 404 until then). Each bulletin names its service (`source.provider`). The services:
// Kärnten (AT-02), Niederösterreich (AT-03), Oberösterreich (AT-04), Salzburg (AT-05), Steiermark (AT-06), Tirol
// (AT-07), Vorarlberg (AT-08), and with Tirol the rest of the Euregio, South Tyrol (IT-32-BZ) and Trentino (IT-32-TN):
// the Euregio's files list each other's regions, so a bulletin can come twice. Texts are the services' own; the files
// are in English. Shapes from the EAWS region file of each service.
import type { AvalancheForecast, AvalancheForecastSource, BBox, ForecastRegion } from '@whitelark/core';
import {
  eawsRegionsUrl,
  forecastsFromCaaml,
  regionsFromEaws,
  type CaamlBulletin,
  type CaamlDocument,
  type EawsRegions,
} from '../common/caaml';
import { getJson, HttpError } from '../common/http';

const FILES = 'https://static.avalanche.report/eaws_bulletins';
export const AUSTRIAN_SERVICES = [
  'AT-02',
  'AT-03',
  'AT-04',
  'AT-05',
  'AT-06',
  'AT-07',
  'AT-08',
  'IT-32-BZ',
  'IT-32-TN',
];

/** Every bulletin once: the Euregio's services list each other's (same bulletin id). */
export function mergeBulletins(docs: CaamlDocument[]): CaamlBulletin[] {
  const byId = new Map<string, CaamlBulletin>();
  for (const d of docs) for (const b of d.bulletins) if (!byId.has(b.bulletinID)) byId.set(b.bulletinID, b);
  return [...byId.values()];
}

const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

export class EawsAdapter implements AvalancheForecastSource {
  readonly id = 'eaws-at';
  private files = new Map<string, Promise<CaamlBulletin[]>>();
  constructor(private services = AUSTRIAN_SERVICES) {}

  /** Each service's file for the day and the next (404 until published: skipped). Fetched once per adapter. */
  private bulletins(from = Date.now()): Promise<CaamlBulletin[]> {
    const days = [dayOf(from), dayOf(from + 86400e3)];
    const key = days.join();
    let p = this.files.get(key);
    if (!p) {
      p = (async () => {
        const tries = days.flatMap((d) =>
          this.services.map((s) => getJson<CaamlDocument>(`${FILES}/${d}/${d}-${s}.json`)),
        );
        const got = await Promise.allSettled(tries);
        const docs = got.flatMap((g) => (g.status === 'fulfilled' ? [g.value] : []));
        const failed = got.flatMap((g) =>
          g.status === 'rejected' && !(g.reason instanceof HttpError && g.reason.status === 404) ? [g.reason] : [],
        );
        // One service down still leaves the others; nothing at all is an error.
        if (!docs.length && failed.length) throw failed[0];
        return mergeBulletins(docs);
      })();
      this.files.set(key, p);
    }
    return p;
  }

  /** All the services' regions, wherever they are: South Tyrol and Trentino reach past Austria's box. */
  async regions(_bbox: BBox): Promise<ForecastRegion[]> {
    const [geos, bulletins] = await Promise.all([
      Promise.all(this.services.map((s) => getJson<EawsRegions>(eawsRegionsUrl(s)))),
      this.bulletins().catch(() => []),
    ]);
    const names = new Map(bulletins.flatMap((b) => b.regions.map((r) => [r.regionID, r.name] as const)));
    const everywhere = { south: -90, west: -180, north: 90, east: 180 };
    const byId = new Map(geos.flatMap((geo) => regionsFromEaws(geo, names, everywhere)).map((r) => [r.id, r] as const));
    return [...byId.values()];
  }

  async forecasts(regionIds: string[], from: Date, to: Date): Promise<AvalancheForecast[]> {
    const wanted = new Set(regionIds);
    const all = forecastsFromCaaml(
      { bulletins: await this.bulletins(from.getTime()) },
      new Date().toISOString(),
      this.id,
    );
    return all.filter(
      (f) => wanted.has(f.regionId) && Date.parse(f.validTo) > from.getTime() && Date.parse(f.validFrom) < to.getTime(),
    );
  }
}
