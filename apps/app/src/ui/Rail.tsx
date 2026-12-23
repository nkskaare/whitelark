// A rail of buttons along one side of the screen, and the panel that opens beside it (docs/PLAN-rails.md). Two of
// them: the side panel on the left (ui/SidePanel: its tabs, pinned layers) and the right rail (App: settings, then the
// map's own buttons, map/MapButtons; no panel). They behave the same; only the buttons differ.
//
// The rail floats over the map, open or closed: each button on its own frame, no frame of the rail's own. Open, the
// panel stands beside it. The buttons never move between the two.
//
// On a phone (docs/PLAN-mobile.md) the panel is a drawer over the map: it slides in beside its rail and reaches the
// screen's far edge (the other rail steps aside meanwhile); a swipe towards its side closes it (ui/Drawer).
// The rail itself can be swiped off the screen; a slim tab at the edge brings it back (tap, or swipe it in). Each
// button's tap area spans the rail's whole width, out to the screen's edge.
import { useRef, useState, type ReactNode } from 'react';
import { Drawer } from './Drawer';
import { useSwipe } from './useSwipe';
import './Rail.css';

export function Rail({
  side,
  label,
  open = false,
  onClose,
  hideKey,
  appear = true,
  buttons,
  children,
}: {
  side: 'left' | 'right';
  /** The rail's name, for screen readers ("Side panel", "Map"). */
  label: string;
  /** The panel is open (a rail without a panel leaves out `open`, `onClose` and `children`). */
  open?: boolean;
  onClose?: () => void;
  /** Where "swiped away" is remembered (phones), one key per side. */
  hideKey: string;
  /** Slide the panel in when it first shows (false: a panel open when the app starts shows at once). */
  appear?: boolean;
  /** The rail's buttons, top to bottom (`<hr />` between groups). */
  buttons: ReactNode;
  /** The panel's content. */
  children?: ReactNode;
}) {
  const [hidden, setHidden] = useState(() => localStorage.getItem(hideKey) === '1');
  const hide = (h: boolean) => {
    setHidden(h);
    localStorage.setItem(hideKey, h ? '1' : '0');
  };
  const out = side === 'left' ? -1 : 1;
  const swipe = useSwipe(
    () => {
      hide(true);
      onClose?.();
    },
    30,
    out,
  );
  const edge = useRef<number | null>(null);
  // What the panel showed last stays in it while it slides away: closing a card also lets go of what it was about.
  const last = useRef(children);
  if (open) last.current = children;

  return (
    <aside className={`dock ${side} ${open ? 'open' : 'folded'} ${hidden ? 'rail-hidden' : ''}`}>
      <nav
        className="panel rail"
        aria-label={label}
        {...swipe.handlers}
        style={swipe.dx ? { transform: `translateX(${swipe.dx}px)`, transition: 'none' } : undefined}
      >
        {buttons}
      </nav>
      {/* Phone: the hidden rail's way back, at the screen's edge: a tap, or a swipe inwards. */}
      {hidden && (
        <button
          className={`rail-tab ${side}`}
          title={`Show the ${side} bar`}
          aria-label={`Show the ${side} bar`}
          onPointerDown={(e) => {
            edge.current = e.clientX;
          }}
          onPointerUp={(e) => {
            if (edge.current !== null && (e.clientX - edge.current) * out <= 0) hide(false);
            edge.current = null;
          }}
          onClick={() => hide(false)}
        />
      )}
      {children !== undefined && onClose && (
        <Drawer open={open} from={side} appear={appear} className="dock-body" onClose={onClose}>
          {last.current}
        </Drawer>
      )}
    </aside>
  );
}
