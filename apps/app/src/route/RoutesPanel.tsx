// The routes menu (docs/PLAN-one-menu.md, R): the user's own as a list, a new one or one from a GPX file, which ready-made
// ones show on the map, and those the user shared or gave a heart. Opened from Routes among the map features, or from the rail where the user pinned it.
import { Button } from '../ui/Button';
import { useRef, useState, type ReactNode } from 'react';
import {
  isActivity,
  MUNTER_SKI,
  parseGpx,
  sharedId,
  withActivity,
  type Activity,
  type Heart,
  type Route,
  type SharedRoute,
} from '@whitelark/core';
import { TbEyeOff, TbFileImport, TbHeartFilled, TbPlus, TbRoute, TbShare2 } from 'react-icons/tb';
import { newRoute } from './store';
import { Section } from '../ui/Section';
import { RouteLine } from '../ui/RouteKinds';
import { ACTIVITY_SYMBOLS } from '../ui/activities';
import { lengthM } from './RouteFacts';
import { useRouteSummaries } from './summaries';
import { hm, km } from './timing';
import './RoutesPanel.css';

/** Shared, or no longer shown to others. */
function SharedSign({ route }: { route?: SharedRoute }) {
  if (!route) return null;
  return route.state ? (
    <TbEyeOff size={13} aria-label={route.state === 'hidden' ? 'Hidden' : 'Taken down'} />
  ) : (
    <TbShare2 size={13} aria-label="Shared" />
  );
}

/** A route in a list: its activity's line, its name, and under it what is known about it. */
function Row({
  name,
  activity,
  facts,
  sign,
  on,
  disabled,
  title,
  onClick,
}: {
  name: string;
  activity?: Activity;
  facts: (string | undefined | false)[];
  sign?: ReactNode;
  /** Open on the map now. */
  on: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <li>
      <button type="button" aria-current={on || undefined} disabled={disabled} title={title} onClick={onClick}>
        {activity ? <RouteLine activity={activity} /> : <TbRoute size={16} />}
        <span className="what">
          <b>{name}</b>
          <span className="muted">{facts.filter(Boolean).join(' · ')}</span>
        </span>
        {sign}
      </button>
    </li>
  );
}

export function RoutesPanel({
  kinds,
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
  /** Which ready-made routes show, in a section of its own. */
  kinds: ReactNode;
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
  const summary = useRouteSummaries(routes);
  const alone = shared?.filter((s) => !routes.some((r) => r.id === s.origin));
  return (
    <>
      <header>
        <div className="title">
          <h1>Routes</h1>
        </div>
      </header>
      <Section id="my-routes" title="My routes" extra={routes.length || undefined}>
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
                const imported: Route = {
                  id: crypto.randomUUID(),
                  name: g.name ?? f.name.replace(/\.gpx$/i, ''),
                  points: g.points,
                  ...(g.description && { description: g.description }),
                  pace: MUNTER_SKI,
                  imported: true,
                };
                onAdd(isActivity(g.type) ? withActivity(imported, g.type) : imported, false);
              } catch (err) {
                setError(`Import failed: ${err instanceof Error ? err.message : err}`);
              }
            }}
          />
        </div>
        {error && <p className="hint">{error}</p>}
        {routes.length > 0 && (
          <ul className="routes">
            {routes.map((r) => {
              const s = summary(r);
              return (
                <Row
                  key={r.id}
                  name={r.name}
                  activity={r.meta?.activities[0]}
                  on={r.id === activeId}
                  sign={<SharedSign route={shared?.find((s) => s.origin === r.id)} />}
                  facts={
                    r.points.length < 2
                      ? ['Not drawn yet']
                      : [
                          km(lengthM(r.points)),
                          s && `↑ ${s.ascent} m`,
                          s && `↓ ${s.descent} m`,
                          s && `${hm(s.hours)} h`,
                          r.meta?.grade?.value,
                          r.meta && ACTIVITY_SYMBOLS[r.meta.activities[0]].name,
                        ]
                  }
                  onClick={() => onSelect(r.id)}
                />
              );
            })}
          </ul>
        )}
      </Section>
      {kinds}
      {!!alone?.length && (
        <Section id="shared-routes" title="Shared" extra={alone.length}>
          <ul className="routes">
            {alone.map((s) => (
              <Row
                key={s.id}
                name={s.name}
                activity={s.activity}
                facts={[km(lengthM(s.points)), ACTIVITY_SYMBOLS[s.activity].name]}
                sign={<SharedSign route={s} />}
                on={sharedId(s.id) === activeId}
                onClick={() => onShared(s)}
              />
            ))}
          </ul>
        </Section>
      )}
      {hearts.length > 0 && (
        <Section id="hearted-routes" title="Hearted" extra={hearts.length}>
          <ul className="routes">
            {hearts.map((h) => (
              <Row
                key={h.id}
                name={h.name ?? 'Unnamed route'}
                activity={h.meta.activities[0]}
                facts={[h.meta.grade?.value, ACTIVITY_SYMBOLS[h.meta.activities[0]].name]}
                sign={<TbHeartFilled size={13} />}
                on={h.id === activeId}
                disabled={!online}
                title={online ? undefined : 'Ready-made routes need the network'}
                onClick={() => onHeart(h)}
              />
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
