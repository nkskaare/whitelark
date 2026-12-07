// The card for a route: stats, Munter timing from the slider's time, the profile with conditions along the way, legs.
// Tap the map to add points while editing; drag them; double-click removes one.
import { useMemo, useState } from 'react';
import {
  legStats, munterHours, routeStats, toGpx,
  type AreaBundle, type LatLon, type Route, type WeatherGrid,
} from '@snowy/core';
import {
  TbArrowBackUp, TbArrowDownRight, TbArrowUpRight, TbArrowsExchange, TbClock, TbFileExport, TbPencil, TbRoute, TbRuler, TbTrash, TbX,
} from 'react-icons/tb';
import { conditionsAlong } from './along';
import type { RouteProfilePoint } from './profile';
import { RouteProfile } from './RouteProfile';
import { download } from './store';

const km = (m: number) => `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
const hm = (h: number) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayClock = (ms: number, ref: number) =>
  new Date(ms).toDateString() === new Date(ref).toDateString() ? clock(ms)
    : `${new Date(ms).toLocaleDateString('en-GB', { weekday: 'short' })} ${clock(ms)}`;

export function RouteCard({ route, profile, onChange, onDelete, onClose, editing, onEditing, bundle, grid, start, onCursor }: {
  route: Route;
  /** Sampled along the route with terrain (see useRouteProfile); the map uses it too. */
  profile?: RouteProfilePoint[];
  onChange: (r: Route) => void;
  onDelete: () => void;
  onClose: () => void;
  editing: boolean;
  onEditing: (on: boolean) => void;
  bundle: AreaBundle;
  grid: WeatherGrid;
  /** Start time = the time slider's time: move the slider to replan the day. */
  start: number;
  onCursor: (p: LatLon | undefined) => void;
}) {
  const [cursor, setCursor] = useState<number>();
  const hours = useMemo(() => (profile ? munterHours(profile, route.pace) : []), [profile, route.pace]);
  const stats = profile && routeStats(profile, hours);
  const legs = useMemo(() => (profile ? legStats(profile, hours) : []), [profile, hours]);
  const along = useMemo(() => (profile ? conditionsAlong(bundle, grid, profile, hours, start) : undefined), [bundle, grid, profile, hours, start]);
  const legEnds = useMemo(() => {
    if (!profile) return [];
    const ends = [0];
    for (let i = 1; i < profile.length; i++) if (i === profile.length - 1 || profile[i + 1].leg !== profile[i].leg) ends.push(i);
    return ends;
  }, [profile]);
  const set = (r: Partial<Route>) => onChange({ ...route, ...r });

  const moveCursor = (i: number | undefined) => {
    setCursor(i);
    onCursor(i === undefined || !profile ? undefined : { lat: profile[i].lat, lon: profile[i].lon });
  };
  const c = cursor !== undefined && profile && along ? cursor : undefined;
  const f = (v: number, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–');

  return (
    <div className="panel point-card route-card">
      <header>
        <TbRoute size={16} />
        <input className="name" value={route.name} onChange={(e) => set({ name: e.target.value })} aria-label="Route name" />
        <button className="ib small" title="Close" onClick={onClose}><TbX /></button>
      </header>

      <div className="tools">
        <button className={`ib small ${editing ? 'on' : ''}`} aria-pressed={editing} title="Edit: tap the map to add points" onClick={() => onEditing(!editing)}><TbPencil /></button>
        <button className="ib small" title="Undo last point" disabled={!route.points.length} onClick={() => set({ points: route.points.slice(0, -1) })}><TbArrowBackUp /></button>
        <button className="ib small" title="Reverse" disabled={route.points.length < 2} onClick={() => set({ points: [...route.points].reverse() })}><TbArrowsExchange /></button>
        <button className="ib small" title="Export GPX (route + timed track)" disabled={!profile}
          onClick={() => download(`${route.name.replace(/[^\w-]+/g, '_')}.gpx`, toGpx(route, profile && { p: profile, times: along?.time }), 'application/gpx+xml')}>
          <TbFileExport />
        </button>
        <span style={{ flex: 1 }} />
        <label className="pace" title="Munter pace: effort units per hour (1 unit = 1 km, or 100 m up / 200 m down)">
          <TbArrowUpRight size={15} />
          <input type="number" min={1} max={12} step={0.5} value={route.pace.up} onChange={(e) => set({ pace: { ...route.pace, up: +e.target.value || 1 } })} />
          <TbArrowDownRight size={15} />
          <input type="number" min={1} max={30} step={1} value={route.pace.down} onChange={(e) => set({ pace: { ...route.pace, down: +e.target.value || 1 } })} />
        </label>
        <button className="ib small" title="Delete route" onClick={onDelete}><TbTrash /></button>
      </div>

      {route.points.length < 2 && <p className="hint">Tap the map to add points. Drag a point to move it, double-click to remove it.</p>}

      {stats && (
        <div className="terrain stats">
          <div title="Distance"><TbRuler size={17} /><b>{km(stats.distance)}</b></div>
          <div title="Climb"><TbArrowUpRight size={17} /><b>{stats.ascent}</b><span className="u">m</span></div>
          <div title="Descent"><TbArrowDownRight size={17} /><b>{stats.descent}</b><span className="u">m</span></div>
          <div title={`Munter: ${route.pace.up} up, ${route.pace.down} down`}><TbClock size={17} /><b>{hm(stats.hours)}</b></div>
        </div>
      )}
      {stats && along && (
        <div className="muted">Start {dayClock(start, start)} (time slider) · arrive {dayClock(along.time[along.time.length - 1], start)} · highest {stats.maxElevation} m</div>
      )}

      {profile && along && (
        <>
          <RouteProfile p={profile} along={along} legEnds={legEnds} cursor={cursor} onCursor={moveCursor} />
          <div className="readout">
            {c !== undefined
              ? <>
                <b>{km(profile[c].d)}</b> · {f(profile[c].elevation)} m · {f(profile[c].slopeDeg)}° · <b>{dayClock(along.time[c], start)}</b> ·
                {' '}{f(along.temp[c], 1)} °C · {f(along.wind[c])}/{f(along.gust[c])} m/s · 0° at {f(along.fl[c])} m
              </>
              : <span className="muted">Touch the profile for the numbers at any point</span>}
          </div>
          <div className="key">
            <span><i className="sw" style={{ background: '#1d4ed84d' }} />below 0 °C (freezing level when you're there)</span>
            <span>∠ slope ≥ 27°</span><span>⚠ slope matches the day's avalanche problem</span>
          </div>

          <div className="legs">
            {legs.map((l, i) => (
              <div key={i} className="leg">
                <span className="n">{i === 0 ? 'S' : i}→{i === legs.length - 1 ? 'E' : i + 1}</span>
                <span>{km(l.distance)}</span>
                <span>↑{l.ascent}</span>
                <span>↓{l.descent}</span>
                <span>{hm(l.hours)}</span>
                <span className="at">{along && clock(along.time[legEnds[i + 1]])}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
