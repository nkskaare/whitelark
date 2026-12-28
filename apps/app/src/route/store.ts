// Saved routes, in the item store (store/items.ts). GPX import/export lives in core.
import { MUNTER_SKI, type Route } from '@whitelark/core';
import { items } from '../store';
import { trackedList } from '../store/tracked';

const saved = trackedList<Route>(items, 'route', (r) => ({ ...r, pace: r.pace ?? MUNTER_SKI }));

export const loadRoutes = saved.load;
export const saveRoutes = saved.save;
/** Tells when another tab (or sync) changed the saved routes, so that this one shows them too. */
export const onRoutesElsewhere = saved.onElsewhere;

export const newRoute = (n: number): Route => ({
  id: crypto.randomUUID(),
  name: `Route ${n}`,
  points: [],
  pace: MUNTER_SKI,
});

export function download(name: string, data: string | Blob, type: string) {
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([data], { type })),
    download: name,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Saves a GPX file named after the route: letters of any language stay, the rest becomes `_`. */
export const downloadGpx = (name: string, gpx: string) =>
  download(
    `${name.replace(/[^\p{L}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '') || 'route'}.gpx`,
    gpx,
    'application/gpx+xml',
  );
