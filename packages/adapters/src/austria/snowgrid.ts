// GeoSphere Austria's SNOWGRID-CL snow model: daily snow depth on a 1 km grid over Austria, from 1961 to yesterday,
// open data (CC BY 4.0, credit GeoSphere Austria), from GeoSphere's Data Hub as time series at points:
//
//   https://dataset.api.hub.geosphere.at/v1/timeseries/historical/snowgrid_cl-v2-1d-1km
//     ?parameters=snow_depth&lat_lon=<lat>,<lon>&lat_lon=…&start=<day>T00:00&end=<day>T00:00&output_format=geojson
//
// Many points per request (300 in about 7 s), answered in the order asked. A point outside the grid's box fails the
// whole request, so those are left out here; inside the box but outside Austria the values are null. Snow depth in
// metres (to cm here). No forecast: the days after yesterday stay empty. Also has the snow's water (swe_tot), which
// has no place in our daily variables yet.
import type {
  DailyConditionsSource,
  DailyGrid,
  DailyPointSeries,
  DailyPointsRequest,
  DailyRequest,
  TileableDailySource,
} from '@whitelark/core';
import { getJson } from '../common/http';
import { addDays, gridPoints, isoDay } from '../common/grid';

const BASE = 'https://dataset.api.hub.geosphere.at/v1/timeseries/historical/snowgrid_cl-v2-1d-1km';
/** The grid's box in degrees, a little inside its edges (EPSG:3416, so its lat/lon box is not quite square). */
export const SNOWGRID_BOX = { south: 46.17, west: 9.4, north: 49.17, east: 17.37 };
/** Points per request: a tile's land points, and a URL of about 6 KB. */
const BATCH = 256;

export type SnowgridData = {
  timestamps: string[];
  features: { properties: { parameters: { snow_depth: { data: (number | null)[] } } } }[];
};

const inBox = (p: { lat: number; lon: number }) =>
  p.lat >= SNOWGRID_BOX.south &&
  p.lat <= SNOWGRID_BOX.north &&
  p.lon >= SNOWGRID_BOX.west &&
  p.lon <= SNOWGRID_BOX.east;

/** One answer's snow depth (cm) per asked point and day; days it doesn't have stay NaN. */
export function depthsFromSnowgrid(doc: SnowgridData, days: string[]): number[][] {
  const at = new Map(doc.timestamps.map((t, i) => [t.slice(0, 10), i]));
  return doc.features.map((f) =>
    days.map((d) => {
      const i = at.get(d),
        v = i === undefined ? null : f.properties.parameters.snow_depth.data[i];
      return v == null || v < 0 ? NaN : Math.round(v * 1000) / 10;
    }),
  );
}

export class SnowgridAdapter implements DailyConditionsSource, TileableDailySource {
  readonly id = 'snowgrid';
  readonly product = { id: 'snowgrid', name: 'SNOWGRID', provider: 'GeoSphere Austria', resolutionKm: 1 };
  constructor(private base = BASE) {}

  async dailyPoints(req: DailyPointsRequest): Promise<DailyPointSeries> {
    const today = new Date();
    const days: string[] = [];
    for (
      let d = addDays(today, -req.pastDays);
      isoDay(d) <= isoDay(addDays(today, req.forecastDays));
      d = addDays(d, 1)
    )
      days.push(isoDay(d));
    const end = [isoDay(addDays(today, -1)), days[days.length - 1]].sort()[0]; // data to yesterday
    const depth: number[][] = req.points.map(() => days.map(() => NaN));
    const inside = req.points.flatMap((p, i) => (inBox(p) ? [i] : []));
    for (let k = 0; k < inside.length && days[0] <= end; k += BATCH) {
      const idx = inside.slice(k, k + BATCH);
      const q = idx.map((i) => `lat_lon=${req.points[i].lat.toFixed(4)},${req.points[i].lon.toFixed(4)}`).join('&');
      const doc = await getJson<SnowgridData>(
        `${this.base}?parameters=snow_depth&${q}&start=${days[0]}T00:00&end=${end}T00:00&output_format=geojson`,
      );
      depthsFromSnowgrid(doc, days).forEach((series, j) => (depth[idx[j]] = series));
    }
    // values[variable][day][point]
    return {
      days,
      forecastFrom: isoDay(addDays(today, 1)),
      values: { snowDepth: days.map((_, d) => depth.map((s) => s[d])) },
    };
  }

  async daily(req: DailyRequest): Promise<DailyGrid> {
    const g = gridPoints(req.bbox, req.dLat, req.dLon);
    const s = await this.dailyPoints({ points: g.points, pastDays: req.pastDays, forecastDays: req.forecastDays });
    return {
      source: this.id,
      fetchedAt: new Date().toISOString(),
      product: this.product,
      bbox: g.bbox,
      nx: g.nx,
      ny: g.ny,
      ...s,
    };
  }
}
