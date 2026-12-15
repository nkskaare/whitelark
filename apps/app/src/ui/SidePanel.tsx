// The sidebar (docs/PLAN-sidebar.md): a rail of icons that always stays, and a panel that opens from it. A tab opens
// the panel on it; the open tab again folds it away. The rail has the panel's tabs (layers, the picked point or route),
// the layer buttons the user pinned there, and settings at the foot. Closed, the rail floats over the map (each button
// on its own frame); open, rail and panel are one frame, the open tab joined to the panel.
//
// On a phone (docs/PLAN-mobile.md) the body is a drawer: it slides in from the left next to the rail and covers the
// screen but a gutter on the right, where the map shows; tap the gutter or swipe the drawer left to close it. The rail
// can be swiped away to the left too; a slim tab at the screen's edge brings it back (tap, or swipe right).
import { Button } from './Button';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Drawer } from './Drawer';
import { useSwipe } from './useSwipe';
import type { IconType } from 'react-icons';
import { TbBuildingBroadcastTower, TbEye, TbMapPin, TbMenu2, TbRoute, TbSettings, TbWindmill } from 'react-icons/tb';
import './SidePanel.css';

export type SideTab = 'layers' | 'point' | 'route' | 'wind' | 'obs' | 'station';

const TABS: { id: SideTab; icon: IconType; label: string }[] = [
  { id: 'layers', icon: TbMenu2, label: 'Weather, forecast and data' },
  { id: 'point', icon: TbMapPin, label: 'Picked point' },
  { id: 'route', icon: TbRoute, label: 'Route' },
  { id: 'wind', icon: TbWindmill, label: 'Local wind model' },
  { id: 'obs', icon: TbEye, label: 'Observation' },
  { id: 'station', icon: TbBuildingBroadcastTower, label: 'Weather station' },
];

const RAIL_KEY = 'whitelark.rail.hidden';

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
  const rail = useSwipe(() => { hideRail(true); onOpen(false); }, 30);
  const edge = useRef<number | null>(null);

  // Opening the panel moves settings to the rail's foot, and closing it back under the other buttons: slide it there.
  // Where it was is read during render, from the page as it still is (as Footer does).
  const settings = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  const from = useRef<number | null>(null);
  if (open !== wasOpen.current) {
    wasOpen.current = open;
    from.current = settings.current?.getBoundingClientRect().top ?? null;
  }
  useLayoutEffect(() => {
    const el = settings.current, top = from.current;
    from.current = null;
    if (!el || top == null) return;
    const dy = top - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(.2, .7, .2, 1)' });
  }, [open]);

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
        <Button ref={settings} icon={TbSettings} className="settings-btn" dot={news} label={`Settings (,)${news ? ': new release notes' : ''}`} onClick={onSettings} />
      </nav>
      {/* Phone: the hidden rail's way back, at the screen's left edge. */}
      {railHidden && (
        <button className="rail-tab" title="Show the side bar" aria-label="Show the side bar"
          onPointerDown={(e) => { edge.current = e.clientX; }}
          onPointerUp={(e) => { if (edge.current !== null && e.clientX - edge.current >= 0) hideRail(false); edge.current = null; }}
          onClick={() => hideRail(false)} />
      )}
      {/* The body slides from the rail (on a phone a drawer over the map, ui/Drawer); open at start, it shows at once. */}
      <Drawer open={open} from="left" appear={false} className="side-body" onClose={() => onOpen(false)}>{children}</Drawer>
    </aside>
  );
}
