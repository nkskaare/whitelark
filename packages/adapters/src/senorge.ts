// Adapter: NVE seNorge snow model (1 km grid, daily, with a few forecast days) → DailyConditionsSource.
// The GTS API serves one point and one theme per request, so we sample our grid points politely.
import type { DailyConditionsSource, DailyGrid, DailyRequest, DailyVariable } from '@snowy/core';
import { HttpError, getJson } from './http';
import { addDays, gridPoints, isoDay, mapLimit, toUtm33 } from './grid';

const THEMES: Partial<Record<DailyVariable, string>> = {
  snowDepth: 'sd',
  newSnowDepth: 'sdfsw', // new snow depth, last 24 h
  snowWetness: 'lwc', // liquid water content, %
  // 'additionalSnowDepth' (drift index, "fokksnøindeks") is listed by the API but returned no data in Dec 2026.
};

type GtsSeries = { NoDataValue: number; StartDate: string; Data: number[] };

export class SeNorgeAdapter implements DailyConditionsSource {
  readonly id = 'senorge';
  readonly product = { id: 'senorge', name: 'seNorge snow model', provider: 'NVE / MET Norway', resolutionKm: 1 };
  constructor(private base = 'https://gts.nve.no/api/GridTimeSeries', private concurrency = 6) {}

  async daily(req: DailyRequest): Promise<DailyGrid> {
    const g = gridPoints(req.bbox, req.dLat, req.dLon);
    const today = new Date();
    const from = isoDay(addDays(today, -req.pastDays)), to = isoDay(addDays(today, req.forecastDays));
    const days: string[] = [];
    for (let d = new Date(`${from}T12:00:00Z`); isoDay(d) <= to; d = addDays(d, 1)) days.push(isoDay(d));

    const values: DailyGrid['values'] = {};
    for (const [v, theme] of Object.entries(THEMES) as [DailyVariable, string][]) {
      const series = await mapLimit(g.points, this.concurrency, async (p) => {
        const [x, y] = toUtm33(p.lon, p.lat);
        let s: GtsSeries;
        try {
          s = await getJson<GtsSeries>(`${this.base}/${Math.round(x)}/${Math.round(y)}/${from}/${to}/${theme}.json`);
        } catch (e) {
          // Fjords, lakes and points outside Norway have no cell.
          if (e instanceof HttpError && e.status === 400 && e.body.includes('No cell')) return [];
          throw e;
        }
        return s.Data.map((d) => (d === s.NoDataValue || d == null ? NaN : Math.round(d * 10) / 10));
      });
      values[v] = days.map((_, d) => series.map((s) => s[d] ?? NaN));
    }
    return {
      source: this.id,
      fetchedAt: new Date().toISOString(),
      product: this.product,
      bbox: g.bbox, nx: g.nx, ny: g.ny,
      days,
      forecastFrom: isoDay(addDays(today, 1)),
      values,
    };
  }
}
