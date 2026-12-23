// Switzerland's signposted routes on foot, by bike and by mountain bike (SwitzerlandMobility, published by the Federal
// Roads Office FEDRO), live from geo.admin.ch. Open: free use, name the source (docs/PLAN-routes.md). Asked by the
// Worker. A long route comes as its stages, each a route here: they are what one does in a day. No grade or climb.
import type { Activity, BBox, LibraryRoute, RouteSource } from '@whitelark/core';
import { linesOf, type LineFeature } from '../common/geojson';
import { GeoAdminLines } from './layers';

/** The three sets, each a source of its own: only those of the shown activities are asked for. */
export type MobilityKind = 'hiking' | 'cycling' | 'mountainbiking';
const KINDS: Record<MobilityKind, { id: string; layer: string; activity: Activity }> = {
  hiking: { id: 'swiss-hiking', layer: 'ch.astra.wanderland', activity: 'hike' },
  cycling: { id: 'swiss-cycling', layer: 'ch.astra.veloland', activity: 'bike' },
  mountainbiking: { id: 'swiss-mountainbiking', layer: 'ch.astra.mountainbikeland', activity: 'mtb' },
};

/** Its id is `<route>.<stage>`, `704.00` for a route in one stage. */
export type MobilityRoute = LineFeature<{ chmobil_title?: string | null }>;

/** "Davosersee Rundweg (Davos Dorf - Davos Dorf)": a round trip. */
const ROUND = /^(.*\S)\s*\((.+) - \2\)$/;

export function routeFromMobility(kind: MobilityKind, f: MobilityRoute): LibraryRoute | undefined {
  const { id, activity } = KINDS[kind],
    lines = linesOf(f.geometry);
  if (!lines.length) return undefined;
  const title = f.properties.chmobil_title?.trim() || undefined,
    round = title ? ROUND.exec(title) : null;
  const [route, stage] = f.id.split('.').map(Number);
  return {
    id: `${id}:${f.id}`,
    ...(title && { name: round ? `${round[1]} (${round[2]})` : title }),
    lines,
    meta: { activities: [activity], marked: true, ...(round && { shape: 'loop' as const }) },
    credit: {
      source: id,
      sourceId: f.id,
      licence: 'opendata.swiss: free use, name the source',
      attribution: '© FEDRO, SwitzerlandMobility',
      url: `https://schweizmobil.ch/en/${kind}-in-switzerland/route-${route}${stage ? `/stage-${stage}` : ''}`,
    },
  };
}

export class SwitzerlandMobility implements RouteSource {
  readonly id: string;
  private readonly lines: GeoAdminLines;
  constructor(
    private readonly kind: MobilityKind,
    userAgent?: string,
  ) {
    this.id = KINDS[kind].id;
    this.lines = new GeoAdminLines(userAgent);
  }

  async inBox({ box, signal }: { box: BBox; signal?: AbortSignal }): Promise<LibraryRoute[]> {
    const found = (await this.lines.inBox(KINDS[this.kind].layer, box, signal)) as MobilityRoute[];
    return found.flatMap((f) => routeFromMobility(this.kind, f) ?? []);
  }

  async byId({ id, signal }: { id: string; signal?: AbortSignal }): Promise<LibraryRoute | undefined> {
    if (!/^\d+\.\d+$/.test(id)) return undefined;
    const f = (await this.lines.byId(KINDS[this.kind].layer, id, signal)) as MobilityRoute | undefined;
    return f && routeFromMobility(this.kind, f);
  }
}
