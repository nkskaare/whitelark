// The route in the side panel: name, tools, stats, legs. Every route opens here: the user's own, and a ready-made one
// tapped on the map (`unsaved`), which is theirs only once they save or edit it. The profile with the conditions along the way is drawn
// under the timeline (RouteDrawer), where it gets the full width.
// Editing its points happens on the map (map/routePoints.ts).
import { CardHead, type CardBack } from '../ui/CardHead';
import { Button } from '../ui/Button';
import { InfoTip } from '../ui/InfoTip';
import { SHARED_SOURCE, toGpx, type Observation, type Route } from '@whitelark/core';
import { NearbyObservations } from '../ui/NearbyObservations';
import {
  TbArrowBackUp,
  TbArrowDownRight,
  TbArrowUpRight,
  TbArrowsExchange,
  TbClock,
  TbDeviceFloppy,
  TbFileExport,
  TbPencil,
  TbRoute,
  TbFlag,
  TbRuler,
  TbShare2,
  TbSun,
  TbTrash,
} from 'react-icons/tb';
import type { RouteProfilePoint } from './profile';
import { downloadGpx } from './store';
import { clock, dayClock, hm, km, type RouteTiming } from './timing';
import { useRouteSun } from './routeSun';
import { Section } from '../ui/Section';
import { OVERLAY_SYMBOLS } from '../ui/symbols';
import { RouteAbout } from './RouteAbout';
import { RouteCredits } from './RouteCredits';
import { RouteFacts } from './RouteFacts';
import { SharedBy } from './SharedBy';
import './RouteCard.css';
/** More legs than this say nothing (a GPX track). A ready-made route shows none: its points are only the line's bends. */
const MANY_LEGS = 40;
/** Over this many points, not all of them have room on the map. */
const MANY_POINTS = 40;

/** A ready-made route just opened from the map. */
export type Unsaved = {
  /** The whole line is on its way, or could not be had; `gone`: the one who shared it no longer does. */
  state: 'loading' | 'failed' | 'gone' | 'ready';
  /** What the line leaves out of the source's: parts across a gap, or side branches. */
  leftOut?: 'gap' | 'branches';
  /** The source's whole line as GPX; absent once the user has changed it. */
  gpx?: () => string;
  onSave: () => void;
};
const DangerIcon = OVERLAY_SYMBOLS.danger.icon;

export function RouteCard({
  route,
  profile,
  timing,
  onChange,
  onPoints,
  onUndo,
  unsaved,
  back,
  onDelete,
  onClose,
  editing,
  onEditing,
  observations,
  onObservation,
  stations,
  avalanche,
  heart,
  share,
  report,
  onPerson,
  photos,
  pages,
}: {
  route: Route;
  profile?: RouteProfilePoint[];
  timing: RouteTiming;
  onChange: (r: Route) => void;
  /** New points: unlike the rest, these can be undone. */
  onPoints: (points: Route['points']) => void;
  /** Takes back the last change of points; absent when there is none. */
  onUndo?: () => void;
  unsaved?: Unsaved;
  /** Back to the routes under the same tap. */
  back?: CardBack;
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
  /** The heart of a ready-made route (account/HeartButton). */
  heart?: React.ReactNode;
  /** Sharing it: whether it is shared, and the form while that is open. Absent where it can't be. */
  share?: { shared: boolean; label?: string; onToggle: () => void; form?: React.ReactNode };
  /** Reporting one that somebody else shared. */
  report?: { onToggle: () => void; form?: React.ReactNode };
  /** Opens everything a person shares; absent when that can't be asked for. */
  onPerson?: (id: string) => void;
  /** The photos on one of the user's own (RoutePhotos). */
  photos?: React.ReactNode;
  /** Phone: lay out as pages in the bottom sheet (docs/PLAN-sheet-pages.md): the route, its avalanche page, and what is along it. */
  pages?: (parts: { route: React.ReactNode; avalanche?: React.ReactNode; nearby?: React.ReactNode }) => React.ReactNode;
}) {
  const { stats, along, legs, legEnds, start } = timing;
  const set = (r: Partial<Route>) => onChange({ ...route, ...r });
  const ready = unsaved?.state === 'ready';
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
        back={back}
        title={
          <input
            className="title-input"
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
          label={
            unsaved
              ? 'Edit: saves a copy among your routes, to change'
              : editing
                ? 'Done editing'
                : 'Edit: add, move and remove points on the map'
          }
          disabled={unsaved && !ready}
          onClick={() => onEditing(!editing)}
        />
        {/* A ready-made route has nothing to undo until it is turned round. */}
        {(onUndo || !unsaved) && (
          <Button
            small
            icon={TbArrowBackUp}
            label="Undo the last change of points"
            disabled={!onUndo}
            onClick={onUndo}
          />
        )}
        <Button
          small
          icon={TbArrowsExchange}
          label="Reverse"
          disabled={route.points.length < 2}
          onClick={() => onPoints([...route.points].reverse())}
        />
        <Button
          small
          icon={TbFileExport}
          label={unsaved?.gpx ? 'Export GPX (the source’s whole line)' : 'Export GPX (route + timed track)'}
          disabled={unsaved?.gpx ? !ready : !profile}
          onClick={() =>
            downloadGpx(
              route.name,
              unsaved?.gpx ? unsaved.gpx() : toGpx(route, profile && { p: profile, times: along?.time }),
            )
          }
        />
        {heart}
        {share && (
          <Button
            small
            icon={TbShare2}
            on={share.shared || !!share.form}
            label={share.label ?? (share.shared ? 'Shared: change it or stop sharing' : 'Share with others')}
            onClick={share.onToggle}
          />
        )}
        {report && (
          <Button small icon={TbFlag} on={!!report.form} label="Report this route" onClick={report.onToggle} />
        )}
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
        {!unsaved && <Button small icon={TbTrash} label="Delete route" onClick={onDelete} />}
      </div>

      {share?.form}
      {report?.form}
      {unsaved && ready && (
        <div className="keep">
          <button type="button" className="btn" onClick={unsaved.onSave}>
            <TbDeviceFloppy size={15} /> Save to my routes
          </button>
          <InfoTip label="What saving does">
            <p>Keeps a copy among your routes, to rename and change. Its credit stays with it.</p>
            <p>
              Export GPX gives the source’s whole line, without heights. A saved copy’s GPX has heights and times too.
            </p>
            <p>Some sources draw a route from its end. If it runs the wrong way, “Reverse” turns it round.</p>
          </InfoTip>
        </div>
      )}
      {unsaved?.state === 'loading' && <p className="hint">Loading the whole route…</p>}
      {unsaved?.state === 'failed' && (
        <p className="hint" role="status">
          The whole route could not be loaded: the map has at most the part near here. Try again in a moment.
        </p>
      )}

      {unsaved?.state === 'gone' && (
        <p className="hint" role="status">
          This route is no longer shared.
        </p>
      )}

      {!unsaved && (editing || route.points.length < 2) && (
        <p className="hint">
          {editing ? 'Tap the map to add points at the end.' : 'Press the pencil, then tap the map to add points.'}
          {editing &&
            route.points.length > 1 &&
            ' Drag a point to move it, tap it to remove it, and drag a small one to put a point in between.'}
          {editing && route.points.length > MANY_POINTS && ' Zoom in to see every point.'}
        </p>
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

      {!unsaved && (
        <RouteAbout
          key={`about-${route.id}`}
          text={route.description}
          onChange={(description) => set({ description })}
        />
      )}
      {photos}

      {route.meta && <RouteFacts meta={route.meta} />}
      {unsaved?.leftOut && (
        <p className="hint">
          {unsaved.leftOut === 'gap'
            ? 'The source’s line has gaps: this follows the longest unbroken stretch.'
            : 'The source’s route has side branches: this follows the longest way through.'}
        </p>
      )}
      {route.from && (
        <>
          <p className="hint">
            A line on a map: snow, weather and avalanche danger decide whether it can be done today.
          </p>
          {route.from.source === SHARED_SOURCE ? (
            <SharedBy credit={route.from} onPerson={onPerson} />
          ) : (
            <RouteCredits credit={route.from} />
          )}
        </>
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
