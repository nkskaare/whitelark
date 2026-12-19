// Whether the performance check's panel is open: from ?perf in the address, or Settings → Advanced.
import { useSyncExternalStore } from 'react';

let open = typeof location !== 'undefined' && new URLSearchParams(location.search).has('perf');
const subs = new Set<() => void>();
export const setPerfOpen = (v: boolean) => {
  open = v;
  subs.forEach((f) => f());
};
export const usePerfOpen = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => open,
  );
