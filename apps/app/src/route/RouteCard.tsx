// The route in the side panel: name, tools, stats, legs. The profile with the conditions along the way is drawn
// under the timeline (RouteDrawer), where it gets the full width.
// Tap the map to add points while editing; drag them; double-click removes one.
import { CardHead } from '../ui/CardHead';
import { Button } from '../ui/Button';
import { toGpx, type Observation, type Route } from '@whitelark/core';
import { NearbyObservations } from '../ui/NearbyObservations';
import {
  TbArrowBackUp,
  TbArrowDownRight,
  TbArrowUpRight,
  TbArrowsExchange,
  TbClock,
  TbFileExport,
  TbPencil,
  TbRoute,
  TbRuler,
  TbSun,
  TbTrash,
} from 'react-icons/tb';
import type { RouteProfilePoint } from './profile';
import { download } from './store';
import { clock, dayClock, hm, km, type RouteTiming } from './timing';
import { useRouteSun } from './routeSun';
import { Section } from '../ui/Section';
import { OVERLAY_SYMBOLS } from '../ui/symbols';
import { RouteCredits } from './RouteCredits';
import './RouteCard.css';
/** More legs than this say nothing (a GPX track). A ready-made route shows none: its points are only the line's bends. */
const MANY_LEGS = 40;
const DangerIcon = OVERLAY_SYMBOLS.danger.icon;

export function RouteCard({
  route,
  profile,
  timing,
  onChange,
  onDelete,
  onClose,
  editing,
  onEditing,
  observations,
  onObservation,
  stations,
  avalanche,
  pages,
}: {
  route: Route;
  profile?: RouteProfilePoint[];
  timing: RouteTiming;
  onChange: (r: Route) => void;
  onDelete: () => void;
  onClose: () => void;
  editing: boolean;
  onEditing: (on: boolean) => void;
  /** Observations to pick those along the route from (avalanche insight on), and what opens one. */
  observations?: Observation[];
  onObservation?: (o: Observation) => void;
  /** Weather stations along the route (a list made by the caller). */
  stations?: React.ReactNode;
  /** The avalanche forecast along the route (RouteAvalanche), with avalanche insight on. */
  avalanche?: React.ReactNode;
  /** Phone: lay out as pages in the bottom sheet (docs/PLAN-sheet-pages.md): the route, its avalanche page, and what is along it. */
  pages?: (parts: { route: React.ReactNode; avalanche?: React.ReactNode; nearby?: React.ReactNode }) => React.ReactNode;
}) {
  const { stats, along, legs, legEnds, start } = timing;
  const set = (r: Partial<Route>) => onChange({ ...route, ...r });
  const sun = useRouteSun(profile, along?.time);
  const nearby =
    route.points.length > 0 && ((observations && onObservation) || stations) ? (
      <>
        {observations && onObservation && (
          <NearbyObservations observations={observations} target={route.points} onOpen={onObservation} />
        )}
        {stations}
      </>
    ) : undefined;

  const card = (
    <div className="card route-card">
      <CardHead
        icon={TbRoute}
        onClose={onClose}
        title={
          <input
            className="name"
            value={route.name}
            onChange={(e) => set({ name: e.target.value })}
            aria-label="Route name"
          />
        }
      />

      <div className="tools">
        <Button
          small
          icon={TbPencil}
          on={editing}
          label="Edit: tap the map to add points"
          onClick={() => onEditing(!editing)}
        />
        <Button
          small
          icon={TbArrowBackUp}
          label="Undo last point"
          disabled={!route.points.length}
          onClick={() => set({ points: route.points.slice(0, -1) })}
        />
        <Button
          small
          icon={TbArrowsExchange}
          label="Reverse"
          disabled={route.points.length < 2}
          onClick={() => set({ points: [...route.points].reverse() })}
        />
        <Button
          small
          icon={TbFileExport}
          label="Export GPX (route + timed track)"
          disabled={!profile}
          onClick={() =>
            download(
              `${route.name.replace(/[^\w-]+/g, '_')}.gpx`,
              toGpx(route, profile && { p: profile, times: along?.time }),
              'application/gpx+xml',
            )
          }
        />
        <span style={{ flex: 1 }} />
        <label className="pace" title="Munter pace: effort units per hour (1 unit = 1 km, or 100 m up / 200 m down)">
          <TbArrowUpRight size={15} />
          <input
            type="number"
            min={1}
            max={30}
            step={0.5}
            value={route.pace.up}
            onChange={(e) => set({ pace: { ...route.pace, up: +e.target.value || 1 } })}
          />
          <TbArrowDownRight size={15} />
          <input
            type="number"
            min={1}
            max={30}
            step={1}
            value={route.pace.down}
            onChange={(e) => set({ pace: { ...route.pace, down: +e.target.value || 1 } })}
          />
        </label>
        <Button small icon={TbTrash} label="Delete route" onClick={onDelete} />
      </div>

      {route.points.length < 2 && (
        <p className="hint">Tap the map to add points. Drag a point to move it, double-click to remove it.</p>
      )}

      {stats && (
        <div className="terrain stats">
          <div title="Distance">
            <TbRuler size={17} />
            <b>{km(stats.distance)}</b>
          </div>
          <div title="Climb">
            <TbArrowUpRight size={17} />
            <b>{stats.ascent}</b>
            <span className="u">m</span>
          </div>
          <div title="Descent">
            <TbArrowDownRight size={17} />
            <b>{stats.descent}</b>
            <span className="u">m</span>
          </div>
          <div title={`Munter: ${route.pace.up} up, ${route.pace.down} down`}>
            <TbClock size={17} />
            <b>{hm(stats.hours)}</b>
          </div>
          {sun && (
            <div title="In direct sun along the way, as you pass each place at the timed hour (terrain and the slope; cloud aside)">
              <TbSun size={17} />
              <b>{hm(sun.sun)}</b>
            </div>
          )}
        </div>
      )}
      {stats && along && (
        <div className="muted">
          Start {dayClock(start, start)} (time slider) · arrive {dayClock(along.time[along.time.length - 1], start)} ·
          highest {stats.maxElevation} m
        </div>
      )}

      {!pages && avalanche && (
        <Section
          id="route-danger"
          title={
            <>
              <DangerIcon size={14} /> Avalanche forecast
            </>
          }
        >
          {avalanche}
        </Section>
      )}
      {!pages && nearby}

      {route.from && <RouteCredits credit={route.from} meta={route.meta} />}

      {legs.length > 0 && !route.from && legs.length <= MANY_LEGS && (
        <div className="legs">
          {legs.map((l, i) => (
            <div key={i} className="leg">
              <span className="n">
                {i === 0 ? 'S' : i}→{i === legs.length - 1 ? 'E' : i + 1}
              </span>
              <span>{km(l.distance)}</span>
              <span>↑{l.ascent}</span>
              <span>↓{l.descent}</span>
              <span>{hm(l.hours)}</span>
              <span className="at">{along && clock(along.time[legEnds[i + 1]])}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
  return pages
    ? pages({
        route: card,
        avalanche: avalanche && <div className="card route-card">{avalanche}</div>,
        nearby: nearby && <div className="card route-card">{nearby}</div>,
      })
    : card;
}
