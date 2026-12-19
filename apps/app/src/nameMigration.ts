// The app was called Snowy until 0.51 (docs/PLAN-rename.md). On first start under the new name, what was saved under
// the old one moves over, so views, routes, settings and the accepted disclaimer stay. Imported first in main.tsx:
// other modules read localStorage when they load.

const OLD = 'snowy.',
  NEW = 'whitelark.';

try {
  const old: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(OLD)) old.push(k);
  }
  for (const k of old) {
    const to = NEW + k.slice(OLD.length);
    if (localStorage.getItem(to) === null) localStorage.setItem(to, localStorage.getItem(k)!);
    localStorage.removeItem(k);
  }
} catch {
  /* storage blocked: nothing to move */
}

// Old caches refill from the network under their new names.
if (typeof caches !== 'undefined') {
  for (const c of [
    'snowy-bundles-v2',
    'snowy-bundles-v3',
    'snowy-conditions-v1',
    'snowy-conditions-v2',
    'snowy-stations-v1',
  ])
    caches.delete(c).catch(() => {});
}
