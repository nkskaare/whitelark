// The side panel: a rail of icons that always stays, and a body that folds away to the side. A tab opens the panel
// on it; the open tab again folds it away. The rail has the
// panel's tabs (layers, the picked point or route), the layer buttons the user pinned there, and settings at the foot.
import type { ReactNode } from 'react';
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
  return (
    <aside className={`side ${open ? 'open' : 'folded'}`}>
      <nav className="panel rail" aria-label="Side panel">
        {TABS.filter((t) => available.has(t.id)).map(({ id, icon: Icon, label }) => (
          <button key={id} className={`ib small ${open && tab === id ? 'on' : ''}`} aria-pressed={open && tab === id}
            title={open && tab === id ? `${label}: click to fold the panel away (P)` : label}
            onClick={() => (open && tab === id ? onOpen(false) : (onTab(id), onOpen(true)))}><Icon /></button>
        ))}
        <hr />
        {pins}
        <hr />
        <button className={`ib small settings-btn ${news ? 'news' : ''}`} title={`Settings (,)${news ? ': new release notes' : ''}`} onClick={onSettings}><TbSettings /></button>
      </nav>
      {open && <div className="panel side-body">{children}</div>}
    </aside>
  );
}
