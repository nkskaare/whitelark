// A folding list of things near a picked point or along a route (observations, stations, routes), nearest or most relevant
// first. Each row: its mark, its name and elevation (and how much higher or lower than the point), how far away (or
// where along the route), and one more line of its own; tap to open it.
import type { ReactNode } from 'react';
import type { IconType } from 'react-icons';
import { Section } from './Section';
import './NearbyList.css';

/** A distance in words: metres to the nearest 50 under a km, then km. */
export const km = (m: number) =>
  m < 950 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(m < 9500 ? 1 : 0)} km`;

export type NearbyRow = {
  key: string;
  /** Before the name: what kind it is. */
  mark: ReactNode;
  name: string;
  /** Under the name, for what has no height of its own. */
  about?: string;
  /** Its height (m), if known. */
  elevation?: number;
  distanceM: number;
  /** Along a route: how far along (m); the distance is then how far off the route it is. */
  alongM?: number;
  /** Under the distance: its age, its latest values. */
  note?: ReactNode;
  onOpen: () => void;
};

export function NearbyList({
  id,
  icon: Icon,
  title,
  here,
  empty,
  rows,
  className = '',
  children,
}: {
  /** Remembers whether it is folded (ui/Section). */
  id: string;
  icon: IconType;
  title: string;
  /** The point's elevation: rows say how much higher or lower they are. */
  here?: number;
  /** Said when the list is empty: how far it looked. */
  empty: string;
  rows: NearbyRow[];
  className?: string;
  /** Under the list. */
  children?: ReactNode;
}) {
  return (
    <Section
      id={id}
      className={`nearby-obs ${className}`}
      title={
        <>
          <Icon size={14} /> {title}
        </>
      }
      extra={rows.length || undefined}
    >
      {!rows.length ? (
        <p className="hint">{empty}</p>
      ) : (
        <ul>
          {rows.map((r) => (
            <li key={r.key}>
              <button type="button" onClick={r.onOpen} title={`${r.name}: open`}>
                {r.mark}
                <span className="what">
                  <b>{r.name}</b>
                  <span className="muted">
                    {r.about}
                    {r.elevation != null && Number.isFinite(r.elevation) && (
                      <>
                        {Math.round(r.elevation)} m
                        {here != null && (
                          <>
                            {' '}
                            <span className={r.elevation >= here ? 'up' : 'down'}>
                              ({r.elevation >= here ? '+' : '−'}
                              {Math.abs(Math.round(r.elevation - here))})
                            </span>
                          </>
                        )}
                      </>
                    )}
                  </span>
                </span>
                <span className="where">
                  <b>{r.alongM != null ? `km ${(r.alongM / 1000).toFixed(1)}` : km(r.distanceM)}</b>
                  <span className="muted">
                    {r.alongM != null && `${km(r.distanceM)} off${r.note ? ' · ' : ''}`}
                    {r.note}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {children}
    </Section>
  );
}
