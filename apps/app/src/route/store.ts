// Saved routes: localStorage for the POC (like views). GPX import/export lives in core.
import { MUNTER_SKI, type Route } from '@whitelark/core';

const KEY = 'whitelark.routes';

export const loadRoutes = (): Route[] => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Route[]).map((r) => ({
      ...r,
      pace: r.pace ?? MUNTER_SKI,
    }));
  } catch {
    return [];
  }
};
export const saveRoutes = (r: Route[]) => localStorage.setItem(KEY, JSON.stringify(r));

export const newRoute = (n: number): Route => ({
  id: crypto.randomUUID(),
  name: `Route ${n}`,
  points: [],
  pace: MUNTER_SKI,
});

export function download(name: string, text: string, type: string) {
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([text], { type })),
    download: name,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
