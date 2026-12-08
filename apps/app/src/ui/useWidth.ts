import { useEffect, useRef, useState } from 'react';

/**
 * Width in px of an element, kept up to date. Charts draw at 1 unit = 1 px, so text stays the same size at any width.
 * Follows the element if it is replaced (e.g. the time track moving between the footer's layouts).
 */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const watched = useRef<{ el: T; ro: ResizeObserver } | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (watched.current?.el === el) return;
    watched.current?.ro.disconnect();
    watched.current = null;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    watched.current = { el, ro };
  });
  useEffect(() => () => watched.current?.ro.disconnect(), []);
  return [ref, w];
}
