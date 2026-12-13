// The sidebar (docs/PLAN-sidebar.md): a rail of icons that always stays, and a panel that opens from it. A tab opens
// the panel on it; the open tab again folds it away. The rail has the panel's tabs (layers, the picked point or route),
// the layer buttons the user pinned there, and settings at the foot. Closed, the rail floats over the map (each button
// on its own frame); open, rail and panel are one frame, the open tab joined to the panel.
//
// On a phone (docs/PLAN-mobile.md) the body is a drawer: it slides in from the left next to the rail and covers the
// screen but a gutter on the right, where the map shows; tap the gutter or swipe the drawer left to close it. The rail
// can be swiped away to the left too; a slim tab at the screen's edge brings it back (tap, or swipe right).
import { Button } from './Button';
import { useRef, useState, type ReactNode } from 'react';
import { useFade } from './useFade';
import type { IconType } from 'react-icons';
import { TbBuildingBroadcastTower, TbEye, TbMapPin, TbMenu2, TbRoute, TbSettings, TbWindmill } from 'react-icons/tb';

export type SideTab = 'layers' | 'point' | 'route' | 'wind' | 'obs' | 'station';

const TABS: { id: SideTab; icon: IconType; label: string }[] = [
  { id: 'layers', icon: TbMenu2, label: 'Weather, forecast and data' },
  { id: 'point', icon: TbMapPin, label: 'Picked point' },
  { id: 'route', icon: TbRoute, label: 'Route' },
  { id: 'wind', icon: TbWindmill, label: 'Local wind model' },
  { id: 'obs', icon: TbEye, label: 'Observation' },
  { id: 'station', icon: TbBuildingBroadcastTower, label: 'Weather station' },
];

/**
 * A horizontal swipe (touch only): follows the finger to the left (`dir` −1, the side panel's drawer) or the right (+1,
 * the map menu's drawer), and says on release whether it went far enough.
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
        if ((e.target as HTMLElement).closest('input, select, textarea')) return;
        if (e.pointerType === 'touch') start.current = { x: e.clientX, y: e.clientY, on: false };
      },
      onClickCapture: (e: React.MouseEvent) => { if (swiped.current) { e.preventDefault(); e.stopPropagation(); swiped.current = false; } },
      onPointerMove: (e: React.PointerEvent) => {
        const s = start.current;
        if (!s) return;
        const x = e.clientX - s.x, y = e.clientY - s.y;
        // Decide once: a mostly sideways move to the left is a swipe; anything else (scrolling) is left alone.
        if (!s.on) {
          if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
          if (x * dir < 8 || Math.abs(y) > Math.abs(x)) { start.current = null; return; }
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
      onPointerCancel: () => { start.current = null; setDx(0); },
    },
  };
}

const RAIL_KEY = 'snowy.rail.hidden';

export function SidePanel({ open, onOpen, tab, onTab, available, pins, onSettings, news, children }: {
  open: boolean;
  onOpen: (open: boolean) => void;
  tab: SideTab;
  onTab: (t: SideTab) => void;
  /** Tabs that have something to show (a point is picked, a route is open). */
  available: Set<SideTab>;
  /** Pinned layer buttons. */
  pins: ReactNode;
  onSettings: () => void;
  /** Release notes not seen yet: a dot on the settings button. */
  news: boolean;
  children: ReactNode;
}) {
  const [railHidden, setRailHidden] = useState(() => localStorage.getItem(RAIL_KEY) === '1');
  const hideRail = (h: boolean) => { setRailHidden(h); localStorage.setItem(RAIL_KEY, h ? '1' : '0'); };
  const body = useSwipe(() => onOpen(false));
  const rail = useSwipe(() => { hideRail(true); onOpen(false); }, 30);
  const edge = useRef<number | null>(null);
  // The body slides and fades in and out (on a phone the drawer slides from the rail); it stays while it goes.
  const fade = useFade(open, 180, false);
  // What it showed, kept while it goes, so it doesn't empty as it leaves.
  const last = useRef<ReactNode>(children);
  if (open) last.current = children;

  return (
    <aside className={`side ${open ? 'open' : 'folded'} ${railHidden ? 'rail-hidden' : ''}`}>
      <nav className="panel rail" aria-label="Side panel" {...rail.handlers}
        style={rail.dx ? { transform: `translateX(${rail.dx}px)`, transition: 'none' } : undefined}>
        {TABS.filter((t) => available.has(t.id)).map(({ id, icon: Icon, label }) => (
          <Button key={id} icon={Icon} className="tab" on={open && tab === id}
            label={open && tab === id ? `${label}: click to fold the panel away (P)` : label}
            onClick={() => (open && tab === id ? onOpen(false) : (onTab(id), onOpen(true)))} />
        ))}
        <hr />
        {pins}
        <hr />
        <Button icon={TbSettings} className="settings-btn" dot={news} label={`Settings (,)${news ? ': new release notes' : ''}`} onClick={onSettings} />
      </nav>
      {/* Phone: the hidden rail's way back, at the screen's left edge. */}
      {railHidden && (
        <button className="rail-tab" title="Show the side bar" aria-label="Show the side bar"
          onPointerDown={(e) => { edge.current = e.clientX; }}
          onPointerUp={(e) => { if (edge.current !== null && e.clientX - edge.current >= 0) hideRail(false); edge.current = null; }}
          onClick={() => hideRail(false)} />
      )}
      {fade.mounted && (
        <div className={`panel side-body ${fade.shown && open ? 'shown' : ''}`} {...body.handlers} inert={!open}
          style={body.dx ? { transform: `translateX(${body.dx}px)`, transition: 'none' } : undefined}>{open ? children : last.current}</div>
      )}
      {/* Phone: the strip of map beside the drawer; a tap closes the drawer. */}
      {open && <div className="side-gutter" aria-hidden="true" onClick={() => onOpen(false)} />}
    </aside>
  );
}
