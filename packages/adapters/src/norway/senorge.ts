// Adapter: NVE seNorge snow model (1 km grid, daily, with a few forecast days) → DailyConditionsSource.
// The GTS API serves one point per GET, or many points per POST (MultiPointTimeSeries); the conditions service uses
// the latter, one request per theme for a tile's points.
import type {
  DailyConditionsSource,
  DailyGrid,
  DailyPointSeries,
  DailyPointsRequest,
  DailyRequest,
  DailyVariable,
  TileableDailySource,
} from '@whitelark/core';
import { HttpError, USER_AGENT, getJson } from '../common/http';
import { addDays, gridPoints, isoDay, mapLimit, toUtm33 } from '../common/grid';

const THEMES: Partial<Record<DailyVariable, string>> = {
  snowDepth: 'sd',
  newSnowDepth: 'sdfsw', // new snow depth, last 24 h
  snowWetness: 'lwc', // liquid water content, %
  // 'additionalSnowDepth' (drift index, "fokksnøindeks") is listed by the API but returned no data in Dec 2026.
};

type GtsSeries = { NoDataValue: number; StartDate: string; Data: number[] };
type GtsMulti = { NoDataValue: number; CellTimeSeries: { X: number; Y: number; Data: number[] }[]; Error?: string };

/** Points per POST: a tile's points (256) fit, and a failing batch is split, so keep batches moderate. */
const BATCH = 256;

export class SeNorgeAdapter implements DailyConditionsSource, TileableDailySource {
  /** Points outside seNorge's grid (sea, lakes, Sweden): one of them fails a whole multi-point request. */
  private noCell = new Set<string>();
  /** The points found without a cell ("x y" in UTM 33), to keep between runs: finding them takes many requests. */
  get pointsWithoutCell() {
    return [...this.noCell];
  }
  set pointsWithoutCell(ps: string[]) {
    for (const p of ps) this.noCell.add(p);
  }

  readonly id = 'senorge';
  readonly product = { id: 'senorge', name: 'seNorge snow model', provider: 'NVE / MET Norway', resolutionKm: 1 };
  constructor(
    private base = 'https://gts.nve.no/api',
    private concurrency = 6,
  ) {}

  /** Many points per theme, in batches. A batch that fails is split in halves until the points without a cell are found. */
  async dailyPoints(req: DailyPointsRequest): Promise<DailyPointSeries> {
    const today = new Date();
    const from = isoDay(addDays(today, -req.pastDays)),
      to = isoDay(addDays(today, req.forecastDays));
    const days: string[] = [];
    for (let d = new Date(`${from}T12:00:00Z`); isoDay(d) <= to; d = addDays(d, 1)) days.push(isoDay(d));
    const utm = req.points.map((p) => toUtm33(p.lon, p.lat).map(Math.round).join(' '));
    const values: DailyPointSeries['values'] = {};
    for (const [v, theme] of Object.entries(THEMES) as [DailyVariable, string][]) {
      const got = new Map<string, number[]>();
      const post = async (pts: string[]): Promise<void> => {
        pts = pts.filter((p) => !this.noCell.has(p));
        if (!pts.length) return;
        let res: GtsMulti;
        try {
          res = await this.post({
            Theme: theme,
            StartDate: from,
            EndDate: to,
            Format: 'json',
            MapCoordinateCsv: pts.join(', '),
          });
        } catch (e) {
          // Points without a cell: one gives "key not present", several "MapCoordinateCsv is invalid".
          if (!(e instanceof HttpError && /not present in the dictionary|MapCoordinateCsv is invalid/.test(e.body)))
            throw e;
          if (pts.length === 1) return void this.noCell.add(pts[0]);
          const half = Math.ceil(pts.length / 2);
          await post(pts.slice(0, half));
          await post(pts.slice(half));
          return;
        }
        for (const c of res.CellTimeSeries)
          got.set(
            `${c.X} ${c.Y}`,
            c.Data.map((d) => (d === res.NoDataValue || d == null ? NaN : Math.round(d * 10) / 10)),
          );
      };
      const unique = [...new Set(utm)];
      for (let k = 0; k < unique.length; k += BATCH) await post(unique.slice(k, k + BATCH));
      values[v] = days.map((_, d) => utm.map((p) => got.get(p)?.[d] ?? NaN));
    }
    return { days, forecastFrom: isoDay(addDays(today, 1)), values };
  }

  private async post(body: object): Promise<GtsMulti> {
    const res = await fetch(`${this.base}/MultiPointTimeSeries/ByMapCoordinateCsv`, {
      method: 'POST',
      signal: AbortSignal.timeout(120_000),
      headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new HttpError(`${res.status} from seNorge: ${text.slice(0, 160)}`, res.status, text);
    return JSON.parse(text) as GtsMulti;
  }

  async daily(req: DailyRequest): Promise<DailyGrid> {
    const g = gridPoints(req.bbox, req.dLat, req.dLon);
    const today = new Date();
    const from = isoDay(addDays(today, -req.pastDays)),
      to = isoDay(addDays(today, req.forecastDays));
    const days: string[] = [];
    for (let d = new Date(`${from}T12:00:00Z`); isoDay(d) <= to; d = addDays(d, 1)) days.push(isoDay(d));

    const values: DailyGrid['values'] = {};
    for (const [v, theme] of Object.entries(THEMES) as [DailyVariable, string][]) {
      const series = await mapLimit(g.points, this.concurrency, async (p) => {
        const [x, y] = toUtm33(p.lon, p.lat);
        let s: GtsSeries;
        try {
          s = await getJson<GtsSeries>(
            `${this.base}/GridTimeSeries/${Math.round(x)}/${Math.round(y)}/${from}/${to}/${theme}.json`,
          );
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
      bbox: g.bbox,
      nx: g.nx,
      ny: g.ny,
      days,
      forecastFrom: isoDay(addDays(today, 1)),
      values,
    };
  }
}
