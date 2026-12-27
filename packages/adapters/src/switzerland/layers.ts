// The lines of a geo.admin.ch layer, live: `identify` by box, and a feature by its id. Free, no key, fair use. It
// answers whole features, also where the box cuts them, at most 200 at a time. Used by the route adapters here, and
// for the wildlife zones (wildlife.ts), which are areas and lines in one layer.
import type { BBox } from '@whitelark/core';
import type { LineFeature } from '../common/geojson';
import { LiveSourceError, USER_AGENT } from '../common/http';
import { notice } from '../common/notice';

const BASE = 'https://api3.geo.admin.ch/rest/services/api/MapServer';
/** The API's most in one answer. */
const PAGE = 200;
/** Never more pages than this for one box: 1000 routes of a kind in a square would be a mistake. */
const MAX_PAGES = 5;

export class GeoAdminLines {
  constructor(private readonly userAgent = USER_AGENT) {}

  private async ask<T>(url: string, signal?: AbortSignal): Promise<T | undefined> {
    const res = await fetch(url, { signal, headers: { 'User-Agent': this.userAgent, Accept: 'application/json' } });
    if (res.status === 404) return undefined;
    if (!res.ok) throw new LiveSourceError(res.status, `geo.admin.ch: ${res.status}`);
    return (await res.json()) as T;
  }

  async inBox<P>(layer: string, box: BBox, signal?: AbortSignal): Promise<LineFeature<P>[]> {
    const out: LineFeature<P>[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = new URLSearchParams({
        geometryType: 'esriGeometryEnvelope',
        geometry: [box.west, box.south, box.east, box.north].join(','),
        sr: '4326',
        tolerance: '0',
        geometryFormat: 'geojson',
        layers: `all:${layer}`,
        limit: String(PAGE),
        offset: String(page * PAGE),
      });
      const answer = await this.ask<{ results?: LineFeature<P>[] }>(`${BASE}/identify?${q}`, signal);
      const found = answer?.results ?? [];
      out.push(...found);
      if (found.length < PAGE) return out;
    }
    notice('too many in one box, the rest left out', { source: layer, reason: `more than ${MAX_PAGES * PAGE}` });
    return out;
  }

  async byId<P>(layer: string, id: string, signal?: AbortSignal): Promise<LineFeature<P> | undefined> {
    const url = `${BASE}/${layer}/${encodeURIComponent(id)}?geometryFormat=geojson&sr=4326`;
    return (await this.ask<{ feature?: LineFeature<P> }>(url, signal))?.feature;
  }
}
