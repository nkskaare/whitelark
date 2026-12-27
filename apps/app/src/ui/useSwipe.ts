// A sideways swipe on a drawer (a rail's panel, ui/Drawer) or a rail (ui/Rail): it follows the finger and closes the
// drawer when let go far enough (ui/Drawer).
import { useRef, useState } from 'react';

/**
 * A horizontal swipe (touch only): follows the finger to the left (`dir` −1: the left rail and its panel) or the right
 * (+1: the right rail and its panel), and says on release whether it went far enough.
 */
export function useSwipe(onDone: () => void, far = 60, dir: -1 | 1 = -1) {
  const start = useRef<{ x: number; y: number; on: boolean } | null>(null);
  // A swipe that started on a button must not also press it (touch keeps the press on the button it began on).
  const swiped = useRef(false);
  const [dx, setDx] = useState(0);
  return {
    dx,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        swiped.current = false;
        // Sliders and fields keep their own sideways drags (a range handle pulled right must not close the drawer).
        // So does a row that scrolls sideways (the view tabs).
        if ((e.target as HTMLElement).closest('input, select, textarea, .view-tabs-row')) return;
        if (e.pointerType === 'touch') start.current = { x: e.clientX, y: e.clientY, on: false };
      },
      onClickCapture: (e: React.MouseEvent) => {
        if (swiped.current) {
          e.preventDefault();
          e.stopPropagation();
          swiped.current = false;
        }
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = start.current;
        if (!s) return;
        const x = e.clientX - s.x,
          y = e.clientY - s.y;
        // Decide once: a mostly sideways move to the left is a swipe; anything else (scrolling) is left alone.
        if (!s.on) {
          if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
          if (x * dir < 8 || Math.abs(y) > Math.abs(x)) {
            start.current = null;
            return;
          }
          s.on = true;
          swiped.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }
        setDx(dir < 0 ? Math.min(0, x) : Math.max(0, x));
      },
      onPointerUp: (e: React.PointerEvent) => {
        const s = start.current;
        start.current = null;
        if (s?.on && (e.clientX - s.x) * dir > far) onDone();
        setDx(0);
      },
      onPointerCancel: () => {
        start.current = null;
        setDx(0);
      },
    },
  };
}
