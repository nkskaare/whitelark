// A ready-made route tapped on the map (docs/PLAN-routes.md): what its source says, before anything is saved. "Open as
// route" fetches the whole line and makes it one of the user's own. Where several lines meet, a list to pick from.
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  TbArrowDownRight,
  TbArrowLeft,
  TbArrowUpRight,
  TbCalendar,
  TbClock,
  TbFileExport,
  TbFlag,
  TbRoute2,
  TbRuler,
  TbSignRight,
  TbTrack,
} from 'react-icons/tb';
import {
  distanceM,
  joinParts,
  libraryGpx,
  openLibraryRoute,
  routeSeason,
  type LibraryRoute,
  type Route,
} from '@whitelark/core';
import { getWholeRoute, wholeRouteQuery } from '../data/routes';
import { ACTIVITY_SYMBOLS } from '../ui/activities';
import { Button } from '../ui/Button';
import { CardHead } from '../ui/CardHead';
import { InfoTip } from '../ui/InfoTip';
import { RouteLine } from '../ui/RouteKinds';
import { Grade, RouteCredits } from './RouteCredits';
import { downloadGpx } from './store';
import { hm, km } from './timing';
import './LibraryCard.css';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec–May": from the first month after a gap to the last before it, round the new year. */
export function monthSpan(months: number[]): string {
  const has = (m: number) => months.includes(((m + 11) % 12) + 1);
  if (months.length === 12) return 'All year';
  const spans = months
    .filter((m) => !has(m - 1))
    .map((first) => {
      let last = first;
      while (has(last + 1)) last++;
      const word = (m: number) => MONTHS[(m - 1) % 12];
      return first === last ? word(first) : `${word(first)}–${word(last)}`;
    });
  return spans.join(', ');
}

const name = (r: LibraryRoute) => r.name ?? 'Route without a name';
const length = (line: { lat: number; lon: number }[]) =>
  line.slice(1).reduce((sum, p, i) => sum + distanceM(line[i], p), 0);

export function LibraryCard({
  routes,
  id,
  onId,
  saved,
  onOpen,
  onSaved,
  onClose,
}: {
  /** The routes under the tap, the nearest first. */
  routes: LibraryRoute[];
  /** The one shown; none: the list. */
  id?: string;
  onId: (id?: string) => void;
  /** The user's own routes: one already made from this is opened instead of a second copy. */
  saved: Route[];
  onOpen: (r: Route) => void;
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const r = routes.find((x) => x.id === id);
  if (!r)
    return (
      <div className="card library-card">
        <CardHead icon={TbRoute2} title={<b>{routes.length} routes here</b>} onClose={onClose} />
        <ul>
          {routes.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => onId(x.id)}>
                <RouteLine activity={x.meta.activities[0]} />
                <span>{name(x)}</span>
                <span className="muted">
                  {x.meta.grade?.value}
                  {/* Of a part, the length would say nothing. */}
                  {!x.partial && ` ${km(x.lines.reduce((s, l) => s + length(l), 0))}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <One
      key={r.id}
      r={r}
      copy={saved.find((s) => s.from?.source === r.credit.source && s.from.sourceId === r.credit.sourceId)}
      onOpen={onOpen}
      onSaved={onSaved}
      onClose={onClose}
      onBack={routes.length > 1 ? () => onId(undefined) : undefined}
    />
  );
}

function One({
  r,
  copy,
  onOpen,
  onSaved,
  onClose,
  onBack,
}: {
  r: LibraryRoute;
  copy?: Route;
  onOpen: (r: Route) => void;
  onSaved: (id: string) => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  const [opening, setOpening] = useState(false),
    [exporting, setExporting] = useState(false),
    [failed, setFailed] = useState(false);
  // The map may hold only the parts of a long trail near the view: the card asks for the rest.
  const asked = useQuery({ ...wholeRouteQuery(r), enabled: !!r.partial });
  const shown = r.partial ? asked.data : r;
  const parts = useMemo(() => shown && joinParts(shown.lines), [shown]);
  const { meta } = shown ?? r,
    { icon: Icon, name: activity } = ACTIVITY_SYMBOLS[meta.activities[0]],
    season = routeSeason(meta),
    s = meta.stated;
  const open = async () => {
    setOpening(true);
    setFailed(false);
    try {
      onOpen(openLibraryRoute(await getWholeRoute(r), crypto.randomUUID()).route);
    } catch {
      setOpening(false);
      setFailed(true);
    }
  };
  const save = async () => {
    setExporting(true);
    setFailed(false);
    try {
      downloadGpx(name(r), libraryGpx(await getWholeRoute(r)));
    } catch {
      setFailed(true);
    }
    setExporting(false);
  };
  return (
    <div className="card library-card">
      <CardHead
        icon={Icon}
        title={<b title={name(r)}>{name(r)}</b>}
        back={onBack && { icon: TbArrowLeft, label: 'Back to the routes here', onClick: onBack }}
        onClose={onClose}
      />
      <div className="facts">
        <span>
          <RouteLine activity={meta.activities[0]} /> {activity}
        </span>
        {season && (
          <span title={season.stated ? 'Season, from the source' : 'The usual season for this activity here'}>
            <TbCalendar size={14} /> {monthSpan(season.months)}
            {!season.stated && ' (usual season)'}
          </span>
        )}
        {meta.groomed !== undefined && (
          <span title="From the source; not whether it is groomed today">
            <TbTrack size={14} /> {meta.groomed ? 'Groomed in season' : 'Not groomed'}
          </span>
        )}
        {meta.marked !== undefined && (
          <span title="From the source">
            <TbSignRight size={14} /> {meta.marked ? 'Marked' : 'Not marked'}
          </span>
        )}
        {meta.grade && <Grade grade={meta.grade} />}
        {meta.target && (
          <span title="Where it goes">
            <TbFlag size={14} /> {meta.target.name}
            {meta.target.elevation !== undefined && `, ${Math.round(meta.target.elevation)} m`}
          </span>
        )}
      </div>
      <div className="terrain">
        <div title="Length of the line">
          <TbRuler size={17} />
          <b>{parts ? km(length(parts.line)) : '–'}</b>
        </div>
        {!!s?.ascent && (
          <div title="Climb, from the source">
            <TbArrowUpRight size={17} />
            <b>{Math.round(s.ascent)}</b> m
          </div>
        )}
        {!!s?.descent && (
          <div title="Descent, from the source">
            <TbArrowDownRight size={17} />
            <b>{Math.round(s.descent)}</b> m
          </div>
        )}
        {s?.hours !== undefined && (
          <div title="Time, from the source">
            <TbClock size={17} />
            <b>{hm(s.hours)}</b>
          </div>
        )}
        {s?.upHours !== undefined && (
          <div title="Time up, from the source">
            <TbClock size={17} />
            <b>{hm(s.upHours)}</b> up
          </div>
        )}
        {s?.downHours !== undefined && (
          <div title="Time down, from the source">
            <TbClock size={17} />
            <b>{hm(s.downHours)}</b> down
          </div>
        )}
      </div>
      {meta.description && <p>{meta.description}</p>}
      {!r.name && <p className="hint">The source has only the line, with no name or grade.</p>}
      {r.partial && asked.isPending && <p className="hint">Loading the whole route…</p>}
      {(failed || asked.isError) && (
        <p className="hint" role="status">
          The whole route could not be loaded: the map has only the part near here. Try again in a moment.
        </p>
      )}
      {parts && (parts.rest.length > 0 || parts.gap) && (
        <p className="hint">
          {parts.gap
            ? 'The source’s line has gaps. Opened as a route, it follows the longest unbroken stretch.'
            : 'This route has side branches. Opened as a route, it follows the longest way through.'}
        </p>
      )}
      <div className="open">
        <button
          type="button"
          className="btn"
          disabled={opening}
          onClick={copy ? () => onSaved(copy.id) : () => void open()}
        >
          <TbRoute2 size={15} /> {copy ? 'Open your copy' : opening ? 'Opening…' : 'Open as route'}
        </button>
        <Button
          small
          icon={TbFileExport}
          label="Export GPX (the line, with its credit)"
          disabled={exporting}
          onClick={() => void save()}
        />
        <InfoTip label="What these do">
          <p>Opening saves a copy among your routes, with its profile, timing, weather along the way and GPX export.</p>
          <p>Export GPX saves the source’s line as a file, without heights. A copy’s GPX has heights and times too.</p>
          <p>Some sources draw a route from its end. If it runs the wrong way, “Reverse” on its card turns it round.</p>
        </InfoTip>
      </div>
      <p className="hint">A line on a map: snow, weather and avalanche danger decide whether it can be done today.</p>
      <RouteCredits credit={r.credit} />
    </div>
  );
}
