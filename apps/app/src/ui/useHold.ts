// Holding a button down on a touch screen for a second action, with a firm haptic tick in the iOS app. A mouse has no
// hold: what it does must have another way too.
import { useEffect, useRef } from 'react';
import { thump } from './haptics';

const HOLD = 500,
  MOVED = 10;

/** Handlers for the button: a press shorter than a hold is `onPress`. */
export function useHold(onHold: () => void, onPress: () => void) {
  const timer = useRef<number>(undefined),
    at = useRef({ x: 0, y: 0 }),
    held = useRef(false),
    hold = useRef(onHold);
  hold.current = onHold;
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      held.current = false;
      if (e.pointerType === 'mouse') return;
      at.current = { x: e.clientX, y: e.clientY };
      stop();
      timer.current = window.setTimeout(() => {
        held.current = true;
        thump();
        hold.current();
      }, HOLD);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (Math.hypot(e.clientX - at.current.x, e.clientY - at.current.y) > MOVED) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    // The browser's own menu for a long press.
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => {
      if (held.current) held.current = false;
      else onPress();
    },
  };
}
