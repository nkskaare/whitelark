// The routes menu (docs/PLAN-one-menu.md, R): the user's own as tabs, a new one or one from a GPX file, which ready-made
// ones show on the map, and those the user shared or gave a heart. On the rail while Routes is on among the map features.
import { Button, Chip } from '../ui/Button';
import { useRef, useState, type ReactNode } from 'react';
import { MUNTER_SKI, parseGpx, type Heart, type Route, type SharedRoute } from '@whitelark/core';
import { TbFileImport, TbHeartFilled, TbPlus } from 'react-icons/tb';
import { newRoute } from './store';
import { SharedSign } from './RouteTabs';
import './RoutesPanel.css';

export function RoutesPanel({
  tabs,
  kinds,
  routes,
  activeId,
  onAdd,
  shared,
  onShared,
  hearts,
  onHeart,
  online,
}: {
  /** The user's routes (RouteTabs). */
  tabs: ReactNode;
  /** Which ready-made routes show (ui/RouteKinds). */
  kinds: ReactNode;
  routes: Route[];
  activeId?: string;
  /** A new route, to be edited straight away. */
  onAdd: (r: Route, edit: boolean) => void;
  /** Those the user shares, where that is known. */
  shared?: SharedRoute[];
  /** Opens a shared one whose own route is gone. */
  onShared: (r: SharedRoute) => void;
  hearts: Heart[];
  onHeart: (h: Heart) => void;
  /** Ready-made routes can be asked for: online, and no offline pack open. */
  online: boolean;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const alone = shared?.filter((s) => !routes.some((r) => r.id === s.origin));
  return (
    <>
      <header className="routes-head">{tabs}</header>
      <div className="ibar route-tools">
        <Button
          icon={TbPlus}
          label="New route: tap the map to add points"
          onClick={() => onAdd(newRoute(routes.length + 1), true)}
        >
          <span>New route</span>
        </Button>
        <Button icon={TbFileImport} label="Import a route from a GPX file" onClick={() => file.current?.click()}>
          <span>Import GPX</span>
        </Button>
        <input
          ref={file}
          type="file"
          accept=".gpx,application/gpx+xml"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              setError(undefined);
              const g = parseGpx(await f.text());
              onAdd(
                {
                  id: crypto.randomUUID(),
                  name: g.name ?? f.name.replace(/\.gpx$/i, ''),
                  points: g.points,
                  pace: MUNTER_SKI,
                  imported: true,
                },
                false,
              );
            } catch (err) {
              setError(`Import failed: ${err instanceof Error ? err.message : err}`);
            }
          }}
        />
      </div>
      {error && <p className="hint">{error}</p>}
      {kinds && <div className="map-layers">{kinds}</div>}
      {!!alone?.length && (
        <div className="hearted">
          <h3>Shared</h3>
          <div className="chips">
            {alone.map((s) => (
              <Chip key={s.id} on={`user:${s.id}` === activeId} onClick={() => onShared(s)}>
                <SharedSign route={s} /> {s.name}
              </Chip>
            ))}
          </div>
        </div>
      )}
      {hearts.length > 0 && (
        <div className="hearted">
          <h3>Hearted</h3>
          <div className="chips">
            {hearts.map((h) => (
              <Chip
                key={h.id}
                on={h.id === activeId}
                disabled={!online}
                title={online ? undefined : 'Ready-made routes need the network'}
                onClick={() => onHeart(h)}
              >
                <TbHeartFilled size={12} /> {h.name ?? 'Unnamed route'}
              </Chip>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
