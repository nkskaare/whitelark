// The side panel (docs/PLAN-sidebar.md): the left rail (ui/Rail) and its panel. The rail has the panel's tabs (layers,
// the picked point or route), the layer buttons the user pinned there, and settings last. A tab opens the panel on it;
// the open tab again folds it away. How the rail and panel look and move is Rail's, the same as the map's rail on the
// right.
import { Button } from './Button';
import type { ReactNode } from 'react';
import { Rail } from './Rail';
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
  return (
    <Rail side="left" label="Side panel" open={open} onClose={() => onOpen(false)} hideKey={RAIL_KEY} appear={false}
      buttons={<>
        {TABS.filter((t) => available.has(t.id)).map(({ id, icon: Icon, label }) => (
          <Button key={id} icon={Icon} className="tab" on={open && tab === id}
            label={open && tab === id ? `${label}: click to fold the panel away (P)` : label}
            onClick={() => (open && tab === id ? onOpen(false) : (onTab(id), onOpen(true)))} />
        ))}
        <hr />
        {pins}
        <hr />
        <Button icon={TbSettings} className="settings-btn" dot={news} label={`Settings (,)${news ? ': new release notes' : ''}`} onClick={onSettings} />
      </>}>
      {children}
    </Rail>
  );
}
