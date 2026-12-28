// The side panel (docs/PLAN-sidebar.md): the left rail (ui/Rail) and its panel. The rail has the panel's tabs (the menu:
// views, weather, map and data; the picked point or route; the routes menu where it is pinned), and the layer buttons the user pinned there (settings is on the
// right rail). A tab opens the panel on it;
// the open tab again folds it away. How the rail and panel look and move is Rail's, the same as the map's rail on the
// right.
import { Button } from './Button';
import type { ReactNode } from 'react';
import { Rail } from './Rail';
import type { IconType } from 'react-icons';
import { TbBuildingBroadcastTower, TbEye, TbMapPin, TbRoute, TbStack2, TbWindmill } from 'react-icons/tb';

/** `routes` is the routes menu, `route` the open route: one button for both. */
export type SideTab = 'layers' | 'routes' | 'point' | 'route' | 'wind' | 'obs' | 'station';

const TABS: { id: SideTab; icon: IconType; label: string }[] = [
  { id: 'layers', icon: TbStack2, label: 'Views, weather and map (L)' },
  { id: 'routes', icon: TbRoute, label: 'Routes' },
  { id: 'point', icon: TbMapPin, label: 'Picked point' },
  { id: 'wind', icon: TbWindmill, label: 'Local wind model' },
  { id: 'obs', icon: TbEye, label: 'Observation' },
  { id: 'station', icon: TbBuildingBroadcastTower, label: 'Weather station' },
];

const RAIL_KEY = 'whitelark.rail.hidden';

export function SidePanel({
  open,
  onOpen,
  tab,
  onTab,
  available,
  pins,
  children,
}: {
  open: boolean;
  onOpen: (open: boolean) => void;
  tab: SideTab;
  onTab: (t: SideTab) => void;
  /** Tabs that have something to show (a point is picked, a route is open). */
  available: Set<SideTab>;
  /** Pinned layer buttons. */
  pins: ReactNode;
  children: ReactNode;
}) {
  const at = tab === 'route' ? 'routes' : tab;
  return (
    <Rail
      side="left"
      label="Side panel"
      open={open}
      onClose={() => onOpen(false)}
      hideKey={RAIL_KEY}
      appear={false}
      buttons={
        <>
          {TABS.filter((t) => available.has(t.id)).map(({ id, icon: Icon, label }) => (
            <Button
              key={id}
              icon={Icon}
              className="tab"
              on={open && at === id}
              label={open && at === id ? `${label}: click to fold the panel away (P)` : label}
              onClick={() => (open && at === id ? onOpen(false) : (onTab(id), onOpen(true)))}
            />
          ))}
          <hr />
          {pins}
        </>
      }
    >
      {children}
    </Rail>
  );
}
