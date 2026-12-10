// Fade an element in and out instead of popping it: it stays mounted while it fades out, and starts hidden the frame
// it mounts, so the fade in runs too. Pair with a CSS opacity transition of the same length on `.fade` / `.fade.shown`.
import { useEffect, useState } from 'react';

export function useFade(show: boolean, ms = 200): { mounted: boolean; shown: boolean } {
  const [mounted, setMounted] = useState(show);
  const [shown, setShown] = useState(false);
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
