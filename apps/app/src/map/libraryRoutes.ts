// Ready-made routes on the map (docs/PLAN-routes.md, "How it is drawn"): one GeoJSON source, and line layers per
// activity, so that each can fade on its own. Turning routes on or off sends no data: the layers' opacity goes up or
// down with MapLibre's transition, and once faded out they are hidden. The class loads the squares in view itself, when
// the map comes to rest: routes stay out of React, which draws again with every step of the time slider. What the menu
// says about loading is a small store (`useRoutesStatus`). Official routes and those people share (docs/PLAN-sharing.md)
// are loaded, ranked and drawn the same way: what sets them apart is their weight (core's `routeWeight`).
import { useSyncExternalStore } from 'react';
import {
  ACTIVITIES,
  filterMonths,
  isOfficial,
  mercatorRange,
  ROUTE_ZOOM,
  routeWeight,
  sourcesFor,
  type Activity,
  type BBox,
  type LibraryRoute,
} from '@whitelark/core';
import type {
  ExpressionSpecification,
  GeoJSONFeatureDiff,
  GeoJSONSource,
  LineLayerSpecification,
  Map as MlMap,
  PointLike,
} from 'maplibre-gl';
import type { Feature, Geometry } from 'geojson';
import { freshFor, getRouteSquare, routeSourcesFor, type RouteSquare } from '../data/routes';
import { fromHidden, onHiddenPeople } from '../route/hiddenPeople';
import { ACTIVITY_SYMBOLS } from '../ui/activities';
import { RouteRank } from './routeRank';

const SOURCE = 'library-routes';
/** Routes load and show from this zoom: a computer's screen holds about 12 squares then. Farther out they would be many. */
export const ROUTES_FROM_ZOOM = 11;
/** At most this many squares of one source for one view, the nearest to its middle: a tilted map reaches to the horizon. */
const MAX_SQUARES = 24;
/** Asked for at once, of each source: a slow one doesn't hold up the others. */
const AT_ONCE = 4;
/** Over this many squares held, those out of view are let go. */
const HOLD = 200;
const FADE_MS = 300;
/** Of the routes of one activity in one square, those with the best places: more of them the closer the map is, or it would be hidden. */
const PLACES_SHOWN: ExpressionSpecification = ['step', ['zoom'], 6, 12, 12, 13, 20];
const PICKED: ExpressionSpecification = ['boolean', ['feature-state', 'picked'], false];
/** On, the lines come in over the first bit of zoom instead of popping. Paler the less a route counts. */
const SHOWN: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  ROUTES_FROM_ZOOM,
  0,
  ROUTES_FROM_ZOOM + 0.3,
  ['case', PICKED, 1, ['+', 0.4, ['*', 0.6, ['get', 'weight']]]],
];

export type RoutesStatus = 'off' | 'zoom' | 'loading' | 'failed' | 'offline' | 'ready' | 'none';
let status: RoutesStatus = 'off';
const listeners = new Set<() => void>();
const setStatus = (s: RoutesStatus) => {
  if (s === status) return;
  status = s;
  for (const f of listeners) f();
};
/** For the menu: whether routes are loading, need the map closer, or failed. */
export const useRoutesStatus = () =>
  useSyncExternalStore(
    (f) => (listeners.add(f), () => void listeners.delete(f)),
    () => status,
  );

const lineId = (a: Activity) => `library-${a}`,
  casingId = (a: Activity) => `library-${a}-casing`;
const key = (s: RouteSquare) => `${s.source}/${s.x}/${s.y}`;

/** Thicker the more a route counts, and with a name than without; the picked one thickest. */
const width = (named: number, unnamed: number, picked: number): ExpressionSpecification => {
  const at = (k: number): ExpressionSpecification => [
    'case',
    PICKED,
    picked * k,
    ['*', ['case', ['get', 'named'], named * k, unnamed * k], ['+', 0.45, ['*', 0.55, ['get', 'weight']]]],
  ];
  return ['interpolate', ['linear'], ['zoom'], 10, at(0.6), 14, at(1)];
};

/** A route's months as one text (",1,2,12,"), as MapLibre can search a text but gives up lists on the way to the screen. */
const monthsText = (months: readonly number[]) => `,${months.join()},`;
const goodIn = (month: number): ExpressionSpecification => ['in', monthsText([month]), ['get', 'months']];

const geometry = (lines: LibraryRoute['lines']): Geometry => ({
  type: 'MultiLineString',
  coordinates: lines.map((l) => l.map((p) => [p.lon, p.lat])),
});

/** `have` with the lines of `more` it lacks; `have` itself when it lacks none. */
function withNew(have: LibraryRoute['lines'], more: LibraryRoute['lines']): LibraryRoute['lines'] {
  const key = (l: LibraryRoute['lines'][number]) => JSON.stringify([l.length, l[0], l[l.length - 1]]);
  const known = new Set(have.map(key)),
    fresh = more.filter((l) => !known.has(key(l)));
  return fresh.length ? [...have, ...fresh] : have;
}

export class LibraryRoutes {
  /** The activities shown now. */
  private shown = new Set<Activity>();
  /** Only the routes good in one of these months; all of them when there are none. */
  private months: readonly number[] = [];
  /** Those users share too. */
  private shared = false;
  /** Only these, the ones the user gave a heart; every one when undefined. */
  private hearted?: readonly string[];
  /** Per activity: what its running fade still has to do. */
  private readonly pending = new Map<Activity, () => void>();
  private online = true;
  /** Squares on the map, with the ids of their routes, and when they came. A route may be in several. */
  private readonly held = new Map<string, { ids: string[]; at: number }>();
  private readonly routes = new Map<string, LibraryRoute>();
  private readonly rank = new RouteRank();
  private picked?: string;
  /** What the source is still taking in: a fade in waits for it. */
  private adding: Promise<unknown> = Promise.resolve();
  /** When the last fade begun is over, and a count of the frames drawn for fades (`redrape`). */
  private fadeEnds = 0;
  private frame = 0;
  /** Counts loads: an older one stops when a newer has begun. */
  private load = 0;
  private gone = false;
  private readonly unsubscribe = onHiddenPeople(() => this.hide());

  /** `before`: the layer they are drawn under. */
  constructor(
    private readonly m: MlMap,
    before?: string,
  ) {
    m.addSource(SOURCE, {
      type: 'geojson',
      attribution: [...new Set(sourcesFor('routes').map((s) => s.attribution))].join(' · '),
      data: { type: 'FeatureCollection', features: [] },
      promoteId: 'id',
      maxzoom: 15,
    });
    const layer = (id: string, a: Activity, paint: LineLayerSpecification['paint']) =>
      m.addLayer(
        {
          id,
          type: 'line',
          source: SOURCE,
          minzoom: ROUTES_FROM_ZOOM,
          filter: this.filter(a),
          layout: {
            'line-cap': 'butt',
            'line-join': 'round',
            visibility: 'none',
            // Those that count most on top.
            'line-sort-key': ['get', 'weight'],
          },
          paint: { ...paint, 'line-opacity': 0, 'line-opacity-transition': { duration: FADE_MS, delay: 0 } },
        },
        before,
      );
    // Every casing under every line, so that crossing routes don't cut each other.
    for (const a of ACTIVITIES)
      layer(casingId(a), a, {
        'line-color': ['case', PICKED, '#000', '#fff'],
        'line-width': width(5, 3, 8),
      });
    for (const a of ACTIVITIES) {
      const { color, dash } = ACTIVITY_SYMBOLS[a];
      layer(lineId(a), a, {
        'line-color': color,
        'line-width': width(2.8, 1.4, 4),
        ...(dash && { 'line-dasharray': dash }),
      });
    }
    m.on('moveend', this.refresh);
  }

  /** What to show. Without a connection to use (`online` false: an offline pack is open), nothing is asked for. */
  show(
    activities: readonly Activity[],
    months: readonly number[],
    online: boolean,
    shared: boolean,
    hearted?: readonly string[],
  ) {
    const next = new Set(activities.filter((a) => ACTIVITIES.includes(a)));
    const on = [...next].filter((a) => !this.shown.has(a)),
      off = [...this.shown].filter((a) => !next.has(a));
    const turned = `${months}` !== `${this.months}` || shared !== this.shared || `${hearted}` !== `${this.hearted}`;
    if (!on.length && !off.length && !turned && online === this.online) return;
    this.shown = next;
    this.online = online;
    this.months = months;
    this.shared = shared;
    this.hearted = hearted;
    for (const a of off) this.fadeOut(a);
    const loaded = this.refresh();
    // Other months, those users share on or off, or other hearts: what shows fades out, and what should show fades in. A filter alone would make them jump.
    if (turned) for (const a of next) if (!on.includes(a)) this.fadeOut(a, () => this.fadeIn(a, loaded));
    for (const a of on) this.fadeIn(a, loaded);
  }

  /** The routes under a point of the screen, the nearest first, each once. */
  at(p: { x: number; y: number }, reach = 10): LibraryRoute[] {
    if (!this.shown.size || this.m.getZoom() < ROUTES_FROM_ZOOM) return [];
    const layers = [...this.shown].map(casingId);
    const ids: string[] = [];
    // Ever wider boxes: what a small one finds is nearer than what only a bigger one does.
    for (const r of reach > 3 ? [2, reach / 2, reach] : [reach]) {
      const box: [PointLike, PointLike] = [
        [p.x - r, p.y - r],
        [p.x + r, p.y + r],
      ];
      for (const f of this.m.queryRenderedFeatures(box, { layers })) {
        const id = String(f.properties.id);
        if (!ids.includes(id)) ids.push(id);
      }
    }
    return ids.flatMap((id) => this.routes.get(id) ?? []);
  }

  /** Marks the route whose card is open. */
  pick(id?: string) {
    if (id === this.picked) return;
    if (this.picked) this.m.setFeatureState({ source: SOURCE, id: this.picked }, { picked: false });
    if (id) this.m.setFeatureState({ source: SOURCE, id }, { picked: true });
    this.picked = id;
  }

  remove() {
    this.gone = true;
    this.unsubscribe();
    this.m.off('moveend', this.refresh);
    this.m.off('render', this.redrape);
    for (const stop of this.pending.values()) stop();
    setStatus('off');
  }

  private setOpacity(a: Activity, to: 0 | typeof SHOWN) {
    for (const id of [casingId(a), lineId(a)]) this.m.setPaintProperty(id, 'line-opacity', to);
    this.fadeEnds = performance.now() + FADE_MS + 100;
    this.m.off('render', this.redrape);
    this.m.on('render', this.redrape);
  }
  /**
   * Over 3D terrain MapLibre (6.21) keeps the lines in textures, and draws those again when a source or the style
   * changes, but not for the frames of a transition: a fade would stay at its first frame. A feature state (of no
   * feature) counts as a change of the source, so one per frame shows the fade.
   */
  private readonly redrape = () => {
    if (performance.now() > this.fadeEnds) this.m.off('render', this.redrape);
    if (this.m.getTerrain()) this.m.setFeatureState({ source: SOURCE, id: 'fade' }, { frame: ++this.frame });
  };
  private setVisible(a: Activity, on: boolean) {
    for (const id of [casingId(a), lineId(a)]) this.m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }

  private filter(a: Activity): ExpressionSpecification {
    return [
      'all',
      ['==', ['get', 'activity'], a],
      this.months.length ? ['any', ...this.months.map(goodIn)] : true,
      // One's own hearts show whatever others think of the route.
      this.hearted ? ['in', ['get', 'id'], ['literal', [...this.hearted]]] : ['<', ['get', 'rank'], PLACES_SHOWN],
      this.shared ? true : ['get', 'official'],
    ];
  }

  private fadeOut(a: Activity, then?: () => void) {
    this.pending.get(a)?.();
    this.setOpacity(a, 0);
    const t = setTimeout(() => {
      this.pending.delete(a);
      this.setVisible(a, false);
      then?.();
    }, FADE_MS + 50);
    this.pending.set(a, () => clearTimeout(t));
  }

  /** Visible first but clear, then up once the lines are in: else they would pop in when the fade is over. */
  private fadeIn(a: Activity, loaded: Promise<void>) {
    this.pending.get(a)?.();
    for (const id of [casingId(a), lineId(a)]) this.m.setFilter(id, this.filter(a));
    this.setVisible(a, true);
    let stopped = false;
    const start = () => {
      if (stopped) return;
      stop();
      this.pending.delete(a);
      this.setOpacity(a, SHOWN);
    };
    // Not on 'idle': wind particles keep the map drawing. A frame or two in, the layers have asked for their tiles.
    let frames = 0;
    const drawn = () => {
      if (++frames > 2 && this.m.isSourceLoaded(SOURCE)) start();
      else this.m.triggerRepaint();
    };
    const whenDrawn = () => {
      if (stopped) return;
      this.m.on('render', drawn);
      this.m.triggerRepaint();
    };
    // Never waits long: a slow square comes in later.
    const latest = setTimeout(start, 1500);
    const stop = () => {
      stopped = true;
      clearTimeout(latest);
      this.m.off('render', drawn);
    };
    this.pending.set(a, stop);
    void loaded.then(whenDrawn);
  }

  /** The squares in view that some shown source covers, the nearest to the middle first. */
  private inView(): RouteSquare[] {
    const b = this.m.getBounds(),
      c = this.m.getCenter();
    const view: BBox = { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
    const r = mercatorRange(view, ROUTE_ZOOM),
      mid = mercatorRange({ south: c.lat, north: c.lat, west: c.lng, east: c.lng }, ROUTE_ZOOM);
    const squares: { x: number; y: number; d: number }[] = [];
    for (let x = r.x0; x <= r.x1; x++)
      for (let y = r.y0; y <= r.y1; y++) squares.push({ x, y, d: Math.hypot(x - mid.x0, y - mid.y0) });
    const near = squares.sort((p, q) => p.d - q.d).slice(0, MAX_SQUARES);
    return routeSourcesFor(view, [...this.shown], this.shared).flatMap((source) =>
      near.map(({ x, y }) => ({ source, x, y })),
    );
  }

  private readonly refresh = async (): Promise<void> => {
    const load = ++this.load;
    if (!this.shown.size) return setStatus('off');
    if (this.m.getZoom() < ROUTES_FROM_ZOOM) return setStatus('zoom');
    const view = this.inView();
    if (!view.length) return setStatus('none');
    const missing = view.filter((s) => {
      const have = this.held.get(key(s));
      return !have || (this.online && have.at < Date.now() - freshFor(s.source));
    });
    if (missing.length && !this.online) return setStatus('offline');
    if (missing.length) setStatus('loading');
    let failed = 0;
    const next = async (of: RouteSquare[]): Promise<void> => {
      const s = of.shift();
      if (!s || load !== this.load || this.gone) return;
      try {
        this.add(s, await getRouteSquare(s));
      } catch {
        failed++;
      }
      return next(of);
    };
    const bySource = [...new Set(missing.map((s) => s.source))].map((id) => missing.filter((s) => s.source === id));
    await Promise.all(bySource.flatMap((of) => Array.from({ length: AT_ONCE }, () => next(of))));
    if (load !== this.load || this.gone) return;
    await this.adding.catch(() => undefined);
    if (load !== this.load || this.gone) return;
    if (this.held.size > HOLD) this.letGo(new Set(view.map(key)));
    const nothing = view.every((s) => !this.held.get(key(s))?.ids.length);
    setStatus(failed ? 'failed' : nothing ? 'none' : 'ready');
  };

  private add(s: RouteSquare, routes: LibraryRoute[]) {
    if (this.gone) return;
    const before = this.held.get(key(s));
    this.held.set(key(s), { ids: routes.map((r) => r.id), at: Date.now() });
    // Another square, or new hearts, may move those already drawn.
    const moved = this.rank.set(key(s), routes);
    // Asked again: what is no longer there goes.
    const remove = before ? this.dropUnheld(before.ids) : [];
    const add: Feature[] = [];
    for (const r of routes) {
      const had = this.routes.get(r.id);
      let now = r;
      if (had && r.partial) {
        // A long trail comes in parts, those near each square: the new ones join those already drawn.
        const lines = withNew(had.lines, r.lines);
        if (lines === had.lines) continue;
        now = { ...had, lines };
      } else if (had && JSON.stringify(had) === JSON.stringify(r)) continue;
      this.routes.set(r.id, now);
      add.push({
        type: 'Feature',
        properties: {
          id: now.id,
          activity: now.meta.activities[0],
          named: !!now.name,
          official: isOfficial(now.credit),
          rank: this.rank.of(now),
          weight: routeWeight(now),
          months: monthsText(filterMonths(now.meta)),
        },
        geometry: geometry(now.lines),
      });
    }
    const fresh = new Set([...add.map((f) => f.properties!.id as string), ...remove]);
    const update: GeoJSONFeatureDiff[] = moved.flatMap((id) => {
      const r = this.routes.get(id);
      if (!r || fresh.has(id)) return [];
      return { id, addOrUpdateProperties: [{ key: 'rank', value: this.rank.of(r) }] };
    });
    if (add.length || update.length || remove.length)
      this.adding = (this.m.getSource(SOURCE) as GeoJSONSource).updateData({ add, update, remove });
  }

  /** Lets go of those of these routes that no square holds; answers which. */
  private dropUnheld(ids: string[]): string[] {
    const still = new Set([...this.held.values()].flatMap((h) => h.ids));
    const gone = ids.filter((id) => !still.has(id));
    for (const id of gone) this.routes.delete(id);
    return gone;
  }

  /** People were hidden, or shown again: theirs go at once, or come back. */
  private hide() {
    const remove = [...this.routes.values()].filter(fromHidden).map((r) => r.id);
    for (const id of remove) this.routes.delete(id);
    if (remove.length) void (this.m.getSource(SOURCE) as GeoJSONSource).updateData({ remove });
    for (const h of this.held.values()) h.at = 0;
    void this.refresh();
  }

  /** Drops the squares out of view, and the routes only they held. */
  private letGo(keep: Set<string>) {
    for (const k of [...this.held.keys()])
      if (!keep.has(k)) {
        this.held.delete(k);
        this.rank.drop(k);
      }
    const remove = this.dropUnheld([...this.routes.keys()]);
    if (remove.length) void (this.m.getSource(SOURCE) as GeoJSONSource).updateData({ remove });
  }
}
