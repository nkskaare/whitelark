// A route's points on the map, and changing them: drag one to move it, tap it for "Remove" (or press Delete), drag or
// tap a small one between two to put a new one in. A long route has hundreds: while it is edited, only those in view
// and with room between them get a marker, so zooming in brings out the rest.
import { Marker, type GeoJSONSource, type Map as MlMap } from 'maplibre-gl';
import type { LatLon, RoutePoint } from '@whitelark/core';
import './routePoints.css';

export type RoutePointsState = {
  points: RoutePoint[];
  editable: boolean;
  /** Only the two ends, while it isn't edited: the bends of a ready-made line say nothing. */
  endsOnly?: boolean;
};

const DRAG = 'route-drag';
/** Over this many points, numbers and points between the ends show only while editing (and then no numbers). */
const MANY_POINTS = 40;
/** Room between two markers, in px, and what a stretch needs for a point between. */
const APART = 24,
  ROOM_BETWEEN = 60;

type Kind = 'point' | 'mid';
type Mark = { kind: Kind; i: number; at: LatLon };

export class RoutePoints {
  private state: RoutePointsState = { points: [], editable: false };
  private picked?: number;
  private readonly marks = new Map<string, Marker>();
  /** The browser sends a click after a drag: it is not a tap. */
  private dragged = 0;

  constructor(
    private readonly m: MlMap,
    private readonly onChange: (points: RoutePoint[]) => void,
  ) {
    m.addSource(DRAG, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    m.addLayer({
      id: DRAG,
      type: 'line',
      source: DRAG,
      paint: { 'line-color': '#000', 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
    });
    m.on('moveend', this.draw);
    addEventListener('keydown', this.onKey, true);
  }

  set(state: RoutePointsState) {
    if (state.points !== this.state.points || !state.editable) this.picked = undefined;
    this.state = state;
    this.draw();
  }

  /** Lets go of the picked point: true when there was one. */
  unpick(): boolean {
    if (this.picked === undefined) return false;
    this.picked = undefined;
    this.draw();
    return true;
  }

  remove() {
    this.m.off('moveend', this.draw);
    removeEventListener('keydown', this.onKey, true);
    for (const mk of this.marks.values()) mk.remove();
    this.marks.clear();
  }

  private take(i: number) {
    this.picked = undefined;
    this.onChange(this.state.points.filter((_, k) => k !== i));
  }
  private readonly onKey = (e: KeyboardEvent) => {
    if (this.picked === undefined || (e.target as HTMLElement).closest?.('input, textarea, select')) return;
    if (e.key === 'Delete' || e.key === 'Backspace') this.take(this.picked);
    else if (e.key === 'Escape') this.unpick();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  /** Which markers to show now. */
  private wanted(): Mark[] {
    const { points, editable, endsOnly } = this.state,
      last = points.length - 1;
    const all = points.map((at, i): Mark => ({ kind: 'point', i, at }));
    if (!editable) return (endsOnly || points.length > MANY_POINTS) && points.length > 2 ? [all[0], all[last]] : all;
    const view = this.m.getBounds();
    const px = points.map((p) => this.m.project([p.lon, p.lat]));
    const far = (a: number, b: number) => Math.hypot(px[a].x - px[b].x, px[a].y - px[b].y);
    const out: Mark[] = [];
    let before: number | undefined;
    for (const mark of all) {
      const { i, at } = mark;
      const must = i === 0 || i === last || i === this.picked;
      if (!must) {
        if (!view.contains([at.lon, at.lat])) continue;
        if ((before !== undefined && far(before, i) < APART) || far(i, last) < APART) continue;
      }
      out.push(mark);
      before = i;
    }
    for (let i = 0; i < last; i++) {
      const a = points[i],
        b = points[i + 1],
        at = { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 };
      if (far(i, i + 1) >= ROOM_BETWEEN && view.contains([at.lon, at.lat])) out.push({ kind: 'mid', i, at });
    }
    return out;
  }

  private readonly draw = () => {
    const want = this.wanted(),
      keys = new Set(want.map((w) => w.kind + w.i));
    for (const [key, mk] of this.marks)
      if (!keys.has(key)) {
        mk.remove();
        this.marks.delete(key);
      }
    const { points, editable } = this.state;
    for (const { kind, i, at } of want) {
      const key = kind + i;
      let mk = this.marks.get(key);
      if (!mk) this.marks.set(key, (mk = this.make(kind, i).setLngLat([at.lon, at.lat]).addTo(this.m)));
      mk.setLngLat([at.lon, at.lat]).setDraggable(editable);
      if (kind === 'mid') continue;
      const el = mk.getElement(),
        picked = i === this.picked;
      el.classList.toggle('edit', editable);
      el.classList.toggle('picked', picked);
      // Near the right edge there is room on the left only.
      el.classList.toggle('left', this.m.project([at.lon, at.lat]).x > this.m.getContainer().clientWidth - 150);
      el.title = editable ? 'Drag to move, tap to remove' : '';
      const name = i === 0 ? 'S' : i === points.length - 1 ? 'E' : points.length > MANY_POINTS ? '' : String(i);
      el.replaceChildren(name, ...(picked ? [this.removeButton(i)] : []));
    }
  };

  private removeButton(i: number) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Remove';
    b.title = 'Remove this point (Delete)';
    // The map would take a press here as the start of a drag.
    for (const type of ['mousedown', 'touchstart']) b.addEventListener(type, (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.take(i);
    });
    return b;
  }

  private make(kind: Kind, i: number) {
    const el = document.createElement('div');
    el.className = kind === 'mid' ? 'route-pt edit mid' : 'route-pt';
    if (kind === 'mid') el.title = 'Drag to put a point in here';
    const mk = new Marker({ element: el, draggable: true });
    /** The points with this one where the marker is now. */
    const moved = () => {
      const { lat, lng } = mk.getLngLat(),
        p = { lat, lon: lng },
        { points } = this.state;
      return kind === 'mid'
        ? [...points.slice(0, i + 1), p, ...points.slice(i + 1)]
        : points.map((x, k) => (k === i ? { ...x, ...p } : x));
    };
    mk.on('drag', () => {
      const at = kind === 'mid' ? i + 1 : i;
      this.dragLine(moved().slice(Math.max(0, at - 1), at + 2));
    });
    mk.on('dragend', () => {
      this.dragged = performance.now();
      this.dragLine([]);
      this.onChange(moved());
    });
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.state.editable || performance.now() - this.dragged < 300) return;
      if (kind === 'mid') return this.onChange(moved());
      this.picked = this.picked === i ? undefined : i;
      this.draw();
    });
    // A long press is a right-click on some phones, so only a mouse removes this way.
    let mouse = false;
    el.addEventListener('pointerdown', (e) => (mouse = e.pointerType === 'mouse'));
    const quick = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.state.editable && kind === 'point' && mouse) this.take(i);
    };
    el.addEventListener('dblclick', quick);
    el.addEventListener('contextmenu', quick);
    return mk;
  }

  private dragLine(points: LatLon[]) {
    (this.m.getSource(DRAG) as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features:
        points.length < 2
          ? []
          : [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: points.map((p) => [p.lon, p.lat]) },
              },
            ],
    });
  }
}
