// The box of a new offline pack (docs/PLAN-packs.md, decision H), drawn on the map while the offline panel makes
// one: the box's outline, the world outside it dimmed, a handle at each corner to change it and one in the middle to
// move it. MapLibre markers, as the route's points (MapView.tsx); the box changes once a handle is let go.
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { BBox } from '@whitelark/core';
import './packBox.css';

const SOURCE = 'pack-box';
const LAYERS = ['pack-box-dim', 'pack-box-line'];
type Handle = 'sw' | 'se' | 'ne' | 'nw' | 'mid';
const HANDLES: Handle[] = ['sw', 'se', 'ne', 'nw', 'mid'];

const at = (b: BBox, h: Handle): [number, number] =>
  h === 'mid'
    ? [(b.west + b.east) / 2, (b.south + b.north) / 2]
    : [h.endsWith('w') ? b.west : b.east, h.startsWith('s') ? b.south : b.north];

/** The box with one handle moved to a place: a corner moves its two sides, the middle the whole box. */
export function moveHandle(b: BBox, h: Handle, lon: number, lat: number): BBox {
  if (h === 'mid') {
    const dx = lon - (b.west + b.east) / 2,
      dy = lat - (b.south + b.north) / 2;
    return { west: b.west + dx, east: b.east + dx, south: b.south + dy, north: b.north + dy };
  }
  const n = { ...b };
  if (h.endsWith('w')) n.west = lon;
  else n.east = lon;
  if (h.startsWith('s')) n.south = lat;
  else n.north = lat;
  // A corner dragged past the opposite one: the box turns round rather than going inside out.
  return {
    west: Math.min(n.west, n.east),
    east: Math.max(n.west, n.east),
    south: Math.min(n.south, n.north),
    north: Math.max(n.south, n.north),
  };
}

/** The world with the box cut out (dimmed), and the box's outline. */
function shapes(b: BBox): GeoJSON.FeatureCollection {
  const ring = [
    [b.west, b.south],
    [b.east, b.south],
    [b.east, b.north],
    [b.west, b.north],
    [b.west, b.south],
  ];
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { part: 'dim' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [-180, -85],
              [180, -85],
              [180, 85],
              [-180, 85],
              [-180, -85],
            ],
            ring.slice().reverse(),
          ],
        },
      },
      { type: 'Feature', properties: { part: 'line' }, geometry: { type: 'LineString', coordinates: ring } },
    ],
  };
}

export class PackBoxEditor {
  private markers = new Map<Handle, maplibregl.Marker>();
  private box: BBox;
  private raising = false;
  /** Keeps the box over every other layer: the map adds and moves its own layers as it goes. */
  private onTop = () => {
    if (this.raising) return;
    this.raising = true;
    requestAnimationFrame(() => {
      this.raising = false;
      // Added once the style is ready (a box made while the map is still loading).
      if (!this.m.getSource(SOURCE)) {
        if (!this.m.isStyleLoaded()) return;
        this.addLayers();
      }
      const order = this.m.getLayersOrder();
      if (order.slice(-LAYERS.length).join() !== LAYERS.join())
        for (const id of LAYERS) if (this.m.getLayer(id)) this.m.moveLayer(id);
    });
  };

  constructor(
    private m: MlMap,
    box: BBox,
    private onChange: (b: BBox) => void,
  ) {
    this.box = box;
    for (const h of HANDLES) {
      const el = document.createElement('div');
      el.className = `pack-box-handle ${h}`;
      el.title = h === 'mid' ? 'Drag to move the box' : 'Drag to change the box';
      el.addEventListener('click', (e) => e.stopPropagation());
      const mk = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(at(box, h)).addTo(m);
      // The outline follows while dragging; the box is set (and its size worked out) once let go.
      mk.on('drag', () => this.draw(this.moved(h, mk)));
      mk.on('dragend', () => {
        this.box = this.moved(h, mk);
        this.place();
        this.onChange(this.box);
      });
      this.markers.set(h, mk);
    }
    m.on('styledata', this.onTop);
    m.on('idle', this.onTop);
    this.onTop();
  }

  private addLayers() {
    this.m.addSource(SOURCE, { type: 'geojson', data: shapes(this.box) });
    this.m.addLayer({
      id: 'pack-box-dim',
      type: 'fill',
      source: SOURCE,
      filter: ['==', ['get', 'part'], 'dim'],
      paint: { 'fill-color': '#000', 'fill-opacity': 0.25 },
    });
    this.m.addLayer({
      id: 'pack-box-line',
      type: 'line',
      source: SOURCE,
      filter: ['==', ['get', 'part'], 'line'],
      paint: { 'line-color': '#000', 'line-width': 2, 'line-dasharray': [3, 2] },
    });
  }

  private moved(h: Handle, mk: maplibregl.Marker) {
    const ll = mk.getLngLat();
    return moveHandle(this.box, h, ll.lng, ll.lat);
  }

  private draw(b: BBox) {
    (this.m.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(shapes(b));
  }

  private place() {
    for (const [h, mk] of this.markers) mk.setLngLat(at(this.box, h));
    this.draw(this.box);
  }

  /** A new box from outside (the panel): drawn, no change reported. */
  set(b: BBox, onChange: (b: BBox) => void) {
    this.onChange = onChange;
    if (JSON.stringify(b) === JSON.stringify(this.box)) return;
    this.box = b;
    this.place();
  }

  remove() {
    this.m.off('styledata', this.onTop);
    this.m.off('idle', this.onTop);
    for (const mk of this.markers.values()) mk.remove();
    for (const id of LAYERS) if (this.m.getLayer(id)) this.m.removeLayer(id);
    if (this.m.getSource(SOURCE)) this.m.removeSource(SOURCE);
  }
}
