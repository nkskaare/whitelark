// Routes in the side panel: saved routes as chips, a new one, or one from a GPX file; and the ready-made ones the user
// gave a heart.
import { Button, Chip } from '../ui/Button';
import { useRef, useState } from 'react';
import { MUNTER_SKI, parseGpx, type Heart, type Route, type SharedRoute } from '@whitelark/core';
import { TbFileImport, TbHeartFilled, TbPlus, TbRoute, TbShare2, TbEyeOff } from 'react-icons/tb';
import { newRoute } from './store';
import { Section } from '../ui/Section';
import './RoutesPanel.css';

/** Shared, or no longer shown to others. */
function SharedSign({ route }: { route?: SharedRoute }) {
  if (!route) return null;
  return route.state ? (
    <TbEyeOff size={12} aria-label={route.state === 'hidden' ? 'Hidden' : 'Taken down'} />
  ) : (
    <TbShare2 size={12} aria-label="Shared" />
  );
}

export function RoutesPanel({
  routes,
  activeId,
  onSelect,
  onAdd,
  shared,
  onShared,
  hearts,
  onHeart,
  online,
}: {
  routes: Route[];
  activeId?: string;
  onSelect: (id: string) => void;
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
    <Section
      id="routes"
      title={
        <>
          <TbRoute size={14} /> My routes
        </>
      }
    >
      <div className="chips">
        {routes.map((r) => (
          <Chip key={r.id} on={r.id === activeId} onClick={() => onSelect(r.id)}>
            <SharedSign route={shared?.find((s) => s.origin === r.id)} /> {r.name}
          </Chip>
        ))}
        <Button
          small
          icon={TbPlus}
          label="New route: tap the map to add points"
          onClick={() => onAdd(newRoute(routes.length + 1), true)}
        />
        <Button small icon={TbFileImport} label="Import GPX" onClick={() => file.current?.click()} />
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
                  ...(g.description && { description: g.description }),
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
    </Section>
  );
}
