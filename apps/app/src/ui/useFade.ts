// Fade (or slide) an element in and out instead of popping it: it stays mounted while it goes, and starts hidden the
// frame it mounts, so the way in runs too. Pair with a CSS transition of the same length keyed on a `shown` class
// (`.fade` / `.fade.shown`, the side panel, the map menu, folding sections). `appear: false` skips the way in when the
// element is there from the start (a section that is already open when its card opens).
import { useEffect, useState } from 'react';

export function useFade(show: boolean, ms = 200, appear = true): { mounted: boolean; shown: boolean } {
  const [mounted, setMounted] = useState(show);
  const [shown, setShown] = useState(!appear && show);
  useEffect(() => {
    if (show) {
      setMounted(true);
      // A moment later, once it has been painted hidden, so the transition runs (a timer, not animation frames:
      // those stop in a hidden tab, which would leave it invisible).
      const t = setTimeout(() => setShown(true), 20);
      return () => clearTimeout(t);
    }
    setShown(false);
    const t = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(t);
  }, [show, ms]);
  return { mounted, shown };
}
