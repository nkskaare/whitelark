// Switzerland's wildlife zones ("Wildruhezonen") and federal game reserves ("Jagdbanngebiete"), with the ways one may take
// through them: two layers of geo.admin.ch, from the environment office FOEN and the cantons. Not every canton has
// reported all of its zones.
import type { BBox, ClosedAnswer, ClosedArea, ClosedSource, ClosedSeason } from '@whitelark/core';
import { linesOf, polygonsOf, type LineFeature, type PolygonFeature } from '../common/geojson';
import { USER_AGENT } from '../common/http';
import { GeoAdminLines } from './layers';

const LAYERS = ['ch.bafu.wrz-wildruhezonen_portal', 'ch.bafu.wrz-jagdbanngebiete_select'];
/** For those without a page of their own. */
const ABOUT = 'https://www.wildruhezonen.ch';

type Zone = {
  wrz_name?: string;
  jb_name?: string;
  schutzs_de?: string;
  bestimmung?: string;
  best_de?: string;
  best_fr?: string;
  best_it?: string;
  schutzzeit?: string;
  zusatzinformation?: string;
  kanton?: string;
  url_kanton?: string;
};
type Way = { wegtyp_de: string };
export type SwissZone = PolygonFeature<Zone>;
export type SwissWay = LineFeature<Way>;

/** The rules (`bestimmung`) that are about snow sports only. */
const SNOW_ONLY = ['R140', 'R150', 'R170'];
/** "Another rule": what it is stands in `zusatzinformation`. */
const OTHER_RULE = /^[RE]900$/;
/** The others are open to some, or some of the time. */
const OPEN_WAY = 'Erlaubter Weg / Route';
const FRENCH = ['VD', 'GE', 'NE', 'JU', 'FR'];

/** "01.12. - 15.04.", also several of them. Nothing where words are part of it ("16.12. bis Ende Skisaison."). */
export function seasonsFromSwiss(text: string): ClosedSeason[] {
  if (/\p{L}/u.test(text)) return [];
  return [...text.matchAll(/(\d+)\.\s*(\d+)\.?\s*[-–]\s*(\d+)\.\s*(\d+)/g)].map(([, d0, m0, d1, m1]) => ({
    from: [+m0, +d0],
    to: [+m1, +d1],
  }));
}

export function closedFromSwiss(layer: string, f: SwissZone): ClosedArea | undefined {
  const p = f.properties,
    shape = polygonsOf(f.geometry);
  if (!shape.length) return undefined;
  const when = p.schutzzeit?.trim() ?? '',
    seasons = seasonsFromSwiss(when),
    said = p.kanton === 'TI' ? p.best_it : FRENCH.includes(p.kanton ?? '') ? p.best_fr : p.best_de,
    more = p.zusatzinformation?.replace(/\s+/g, ' ').trim(),
    rule = OTHER_RULE.test(p.bestimmung ?? '') && more ? more : said;
  return {
    id: `swiss-closed:${layer.endsWith('_select') ? 'reserve' : 'zone'}:${f.id}`,
    name: (p.wrz_name ?? p.jb_name ?? '').replace(/\s*\(Nr\..*\)\s*$/, ''),
    binding: p.schutzs_de !== 'empfohlen',
    seasons,
    ...(!seasons.length && when ? { when } : {}),
    ...(SNOW_ONLY.includes(p.bestimmung ?? '') ? { snowOnly: true } : {}),
    ...(rule ? { rule } : {}),
    url: p.url_kanton?.startsWith('https://') ? p.url_kanton : ABOUT,
    shape,
  };
}

export class SwissWildlife implements ClosedSource {
  readonly id = 'swiss-closed';
  private readonly layers: GeoAdminLines;
  constructor(userAgent = USER_AGENT) {
    this.layers = new GeoAdminLines(userAgent);
  }

  async inBox({ box, signal }: { box: BBox; signal?: AbortSignal }): Promise<ClosedAnswer> {
    const found = await Promise.all(
      LAYERS.map(async (layer) => {
        const all: (SwissZone | SwissWay)[] = await this.layers.inBox<Zone & Way>(layer, box, signal);
        const zones = all.filter((f): f is SwissZone => !!f.geometry?.type.endsWith('Polygon'));
        const ways = all.filter((f): f is SwissWay => !!f.geometry?.type.endsWith('LineString'));
        return {
          areas: zones.flatMap((f) => closedFromSwiss(layer, f) ?? []),
          ways: ways.filter((f) => f.properties.wegtyp_de === OPEN_WAY).flatMap((f) => linesOf(f.geometry)),
        };
      }),
    );
    return { areas: found.flatMap((f) => f.areas), ways: found.flatMap((f) => f.ways) };
  }
}
