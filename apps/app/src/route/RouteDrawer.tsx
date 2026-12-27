// Under the timeline: the route profile at full width, with the numbers at the touched spot and the key beside it
// (ui/GraphDrawer).
import type { RouteProfilePoint } from './profile';
import { RouteProfile } from './RouteProfile';
import { dayClock, km, type RouteTiming } from './timing';
import { GraphDrawer } from '../ui/GraphDrawer';

/** More numbers than this run into each other. */
const MANY_LEGS = 40;

export function RouteDrawer({
  profile,
  timing,
  marks,
  waiting,
  cursor,
  onCursor,
  photos,
  onPhoto,
  onPlace,
}: {
  profile?: RouteProfilePoint[];
  timing: RouteTiming;
  /** Number the route's points: not for a ready-made one, whose points are only the line's bends. */
  marks: boolean;
  /** Its line or heights are on their way. */
  waiting: boolean;
  cursor?: number;
  onCursor: (i: number | undefined) => void;
  /** Photos on the line, and opening one. */
  photos: { id: string; d: number }[];
  onPhoto: (id: string) => void;
  /** While a photo waits for its place: a tap gives it. */
  onPlace?: (p: RouteProfilePoint) => void;
}) {
  const { along, start } = timing;
  const legEnds = marks && timing.legEnds.length <= MANY_LEGS ? timing.legEnds : [];
  const c = cursor !== undefined && profile && along ? cursor : undefined;
  const f = (v: number, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–');
  return (
    <GraphDrawer
      graph={(width) =>
        profile && along ? (
          <RouteProfile
            width={width}
            p={profile}
            along={along}
            legEnds={legEnds}
            cursor={cursor}
            onCursor={onCursor}
            photos={photos}
            onPhoto={onPhoto}
            onPlace={onPlace}
          />
        ) : (
          <p className="hint">{waiting ? 'Working out the profile…' : 'Add two points or more to see the profile.'}</p>
        )
      }
      readout={
        c !== undefined && profile && along ? (
          <>
            <b>{km(profile[c].d)}</b> · {f(profile[c].elevation)} m · {f(profile[c].slopeDeg)}°<br />
            <b>{dayClock(along.time[c], start)}</b> · {f(along.temp[c], 1)} °C
            <br />
            {f(along.wind[c])}/{f(along.gust[c])} m/s · 0 °C at {f(along.fl[c])} m
          </>
        ) : (
          <span className="muted">Touch the profile for the numbers at any point</span>
        )
      }
      keys={[
        { mark: 'frozen', text: "below 0 °C when you're there" },
        { text: '∠ slope ≥ 27°' },
        { text: "⚠ slope matches the day's avalanche problem" },
        { mark: 'dots', text: 'gusts' },
      ]}
    />
  );
}
