// The open route's photos on the map: a small camera at each one's spot, with a beak the way it pointed. Those that would
// lie over each other become one with their number, and part when the map comes closer.
import { Marker, type Map as MlMap } from 'maplibre-gl';
import type { LatLon } from '@whitelark/core';
import './photoMarks.css';

export type PhotoMark = { id: string; at: LatLon; heading?: number };

/** Nearer each other than this, in px, they are one. */
const APART = 26;
const CAMERA =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 7h1a2 2 0 0 0 2-2a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1a2 2 0 0 0 2 2h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2"/><circle cx="12" cy="13" r="3"/></svg>';

export class PhotoMarks {
  private photos: PhotoMark[] = [];
  private current?: string;
  private marks: Marker[] = [];

  constructor(
    private readonly m: MlMap,
    private readonly onOpen: (id: string) => void,
  ) {
    m.on('moveend', this.draw);
  }

  /** `current`: the one last looked at. */
  set(photos: PhotoMark[], current?: string) {
    this.photos = photos;
    this.current = current;
    this.draw();
  }

  remove() {
    this.m.off('moveend', this.draw);
    for (const mk of this.marks) mk.remove();
    this.marks = [];
  }

  private readonly draw = () => {
    if (!this.photos.length && !this.marks.length) return;
    for (const mk of this.marks) mk.remove();
    const groups: { x: number; y: number; of: PhotoMark[] }[] = [];
    for (const p of this.photos) {
      const { x, y } = this.m.project([p.at.lon, p.at.lat]);
      const near = groups.find((g) => Math.hypot(g.x - x, g.y - y) < APART);
      if (near) near.of.push(p);
      else groups.push({ x, y, of: [p] });
    }
    // The one last looked at on top: added last, as a z-index would put it over the panels too.
    const isCurrent = (g: { of: PhotoMark[] }) => +g.of.some((p) => p.id === this.current);
    groups.sort((a, b) => isCurrent(a) - isCurrent(b));
    this.marks = groups.map(({ of }) => {
      const shown = of.find((p) => p.id === this.current) ?? of[0],
        el = document.createElement('button');
      el.type = 'button';
      el.className = 'photo-mark';
      el.classList.toggle('current', shown.id === this.current);
      el.title = of.length > 1 ? `${of.length} photos` : 'Photo';
      el.setAttribute('aria-label', el.title);
      el.innerHTML = CAMERA;
      if (of.length > 1) el.append(String(of.length));
      else if (shown.heading !== undefined) {
        const beak = document.createElement('i');
        beak.style.rotate = `${shown.heading - this.m.getBearing()}deg`;
        el.append(beak);
      }
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onOpen(shown.id);
      });
      return new Marker({ element: el }).setLngLat([shown.at.lon, shown.at.lat]).addTo(this.m);
    });
  };
}
