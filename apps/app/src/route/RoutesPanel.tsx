// Routes in the side panel: saved routes as chips, a new one, or one from a GPX file.
import { Button, Chip } from '../ui/Button';
import { useRef, useState } from 'react';
import { MUNTER_SKI, parseGpx, type Route } from '@whitelark/core';
import { TbFileImport, TbPlus, TbRoute } from 'react-icons/tb';
import { newRoute } from './store';
import { Section } from '../ui/Section';

export function RoutesPanel({
  routes,
  activeId,
  onSelect,
  onAdd,
}: {
  routes: Route[];
  activeId?: string;
  onSelect: (id: string) => void;
  /** A new route, to be edited straight away. */
  onAdd: (r: Route, edit: boolean) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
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
            {r.name}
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
                  pace: MUNTER_SKI,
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
    </Section>
  );
}
