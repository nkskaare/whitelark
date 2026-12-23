// Switzerland's ski and snowshoe routes (swisstopo with the Swiss Alpine Club SAC), live from geo.admin.ch
// (`layers.ts`). Free, no key, swisstopo's open data terms (docs/PLAN-routes.md). Asked by the Worker.
import type { BBox, LibraryRoute, RouteMeta, RouteSource } from '@whitelark/core';
import { linesOf, type LineFeature } from '../common/geojson';
import { GeoAdminLines } from './layers';

const ID = 'swiss-snow-routes';

type Kind = { layer: string; meta: Pick<RouteMeta, 'activities'>; scale: string; about: string };
/** The two sets, by the word our ids start with. */
const KINDS: Record<string, Kind> = {
  ski: {
    layer: 'ch.swisstopo-karto.skitouren',
    meta: { activities: ['ski-tour'] },
    scale: 'SAC ski touring scale',
    about:
      'From F (easy), PD (a little difficult), AD (fairly difficult) and D (difficult) to TD, ED and EX, with + and − between. For good conditions: it says nothing about avalanche danger.',
  },
  snowshoe: {
    layer: 'ch.swisstopo-karto.schneeschuhrouten',
    meta: { activities: ['snowshoe'] },
    scale: 'SAC snowshoe scale',
    about:
      'From WT1 (easy) to WT6 (difficult alpine). For good conditions: it says nothing about the avalanche danger today.',
  },
};

export type SwissRoute = LineFeature<{
  name?: string | null;
  name_de?: string | null;
  target_name?: string | null;
  target_altitude?: number | null;
  difficulty_en?: string | null;
  /** `03:30 h`. */
  ascent_time_label?: string | null;
  descent_time_label?: string | null;
  /** Metres, as text. */
  ascent_altitude?: string | null;
  descent_altitude?: string | null;
  url_sac_en?: string | null;
}>;

/** What the name says where there is no information about the route. */
const NO_INFORMATION = /^Keine Routeninfo/i;

const metres = (s?: string | null) => (s && Number.isFinite(Number(s)) ? Number(s) : undefined);
const hours = (s?: string | null) => {
  const m = s && /^(\d+):(\d\d)/.exec(s);
  return m ? Number(m[1]) + Number(m[2]) / 60 : undefined;
};
/** An object without its undefined values; undefined when nothing is left. */
function some<T extends object>(o: T): T | undefined {
  const kept = Object.entries(o).filter(([, v]) => v !== undefined);
  return kept.length ? (Object.fromEntries(kept) as T) : undefined;
}

/** One route in our words. `kind`: which of the two sets it is from. Undefined for one without a line. */
export function routeFromSwiss(kind: string, f: SwissRoute): LibraryRoute | undefined {
  const { layer: _, meta, scale, about } = KINDS[kind];
  const p = f.properties,
    lines = linesOf(f.geometry);
  if (!lines.length) return undefined;
  const way = [p.name, p.name_de].find((n) => n && !NO_INFORMATION.test(n)) ?? undefined,
    target = p.target_name || undefined;
  const stated = some({
    ascent: metres(p.ascent_altitude),
    descent: metres(p.descent_altitude),
    upHours: hours(p.ascent_time_label),
    downHours: hours(p.descent_time_label),
  });
  // Every ski line is drawn from the valley up, descents ("Abfahrt nach …") too: those are turned round. A descent has
  // little climb (checked on some 450 routes, 2026-12-23). A tour from one valley to the next may still run backwards:
  // its numbers don't tell.
  const downhill = kind === 'ski' && !!stated?.descent && (stated.ascent ?? 0) < stated.descent / 4;
  if (downhill) lines.reverse().forEach((l) => l.reverse());
  const sourceId = `${kind}:${f.id}`;
  return {
    id: `${ID}:${sourceId}`,
    // The summit, then the way there ("Witihüreli P. 2623: Von Teufi (Dischma)"): the way alone says little on a map.
    name: [target, way].filter(Boolean).join(': ') || undefined,
    lines,
    meta: {
      ...meta,
      ...(p.difficulty_en && { grade: { value: p.difficulty_en, scale, about } }),
      ...(target && { target: { name: target, ...(p.target_altitude && { elevation: p.target_altitude }) } }),
      ...(stated && { stated }),
    },
    credit: {
      source: ID,
      sourceId,
      licence: 'swisstopo open data: free use, name the source',
      attribution: '© swisstopo, SAC',
      ...(p.url_sac_en && { url: p.url_sac_en }),
    },
  };
}

export class SwissSnowRoutes implements RouteSource {
  readonly id = ID;
  private readonly lines: GeoAdminLines;
  constructor(userAgent?: string) {
    this.lines = new GeoAdminLines(userAgent);
  }

  async inBox({ box, signal }: { box: BBox; signal?: AbortSignal }): Promise<LibraryRoute[]> {
    const ofKind = async (kind: string) => {
      const found = (await this.lines.inBox(KINDS[kind].layer, box, signal)) as SwissRoute[];
      return found.flatMap((f) => routeFromSwiss(kind, f) ?? []);
    };
    return (await Promise.all(Object.keys(KINDS).map(ofKind))).flat();
  }

  async byId({ id, signal }: { id: string; signal?: AbortSignal }): Promise<LibraryRoute | undefined> {
    const [, kind, feature] = /^(\w+):(\{?[\w-]+\}?)$/.exec(id) ?? [];
    if (!feature || !Object.hasOwn(KINDS, kind)) return undefined;
    const f = (await this.lines.byId(KINDS[kind].layer, feature, signal)) as SwissRoute | undefined;
    return f && routeFromSwiss(kind, f);
  }
}
