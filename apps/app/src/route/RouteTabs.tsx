// The user's routes as tabs, over the routes menu and over the open route, so that it shows which one is being changed. The
// first tab is the menu itself; a ready-made route, or the list of those under a tap, has a tab while it is open.
import type { Route, SharedRoute } from '@whitelark/core';
import { TbEyeOff, TbRoute, TbShare2 } from 'react-icons/tb';
import { Chip } from '../ui/Button';
import { TabRow } from '../ui/TabRow';

/** Shared, or no longer shown to others. */
export function SharedSign({ route }: { route?: SharedRoute }) {
  if (!route) return null;
  return route.state ? (
    <TbEyeOff size={12} aria-label={route.state === 'hidden' ? 'Hidden' : 'Taken down'} />
  ) : (
    <TbShare2 size={12} aria-label="Shared" />
  );
}

export function RouteTabs({
  routes,
  shared,
  picked,
  other,
  onMenu,
  onSelect,
  onOther,
}: {
  routes: Route[];
  shared?: SharedRoute[];
  /** The route shown, by its id; 'menu', or 'other'. */
  picked: string;
  /** What is open and not one of the user's: a ready-made route's name. */
  other?: string;
  onMenu: () => void;
  onSelect: (id: string) => void;
  onOther: () => void;
}) {
  return (
    <TabRow label="Routes" picked={picked}>
      <Chip className="tab-item" on={picked === 'menu'} title="All about routes" onClick={onMenu}>
        <TbRoute size={14} /> Routes
      </Chip>
      {other !== undefined && (
        <Chip className="tab-item" on={picked === 'other'} title={`${other}: not one of yours`} onClick={onOther}>
          {other}
        </Chip>
      )}
      {routes.map((r) => (
        <Chip key={r.id} className="tab-item" on={r.id === picked} title={r.name} onClick={() => onSelect(r.id)}>
          <SharedSign route={shared?.find((s) => s.origin === r.id)} /> {r.name}
        </Chip>
      ))}
    </TabRow>
  );
}
