// Under the timeline: the route profile at full width, with the numbers at the touched spot and the key beside it
// (ui/GraphDrawer).
import type { RouteProfilePoint } from './profile';
import { RouteProfile } from './RouteProfile';
import { dayClock, km, type RouteTiming } from './timing';
import { GraphDrawer } from '../ui/GraphDrawer';

export function RouteDrawer({
  profile,
  timing,
  cursor,
  onCursor,
}: {
  profile?: RouteProfilePoint[];
  timing: RouteTiming;
  cursor?: number;
  onCursor: (i: number | undefined) => void;
}) {
  const { along, legEnds, start } = timing;
  const c = cursor !== undefined && profile && along ? cursor : undefined;
  const f = (v: number, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '–');
  return (
    <GraphDrawer
      graph={(width) =>
        profile && along ? (
          <RouteProfile width={width} p={profile} along={along} legEnds={legEnds} cursor={cursor} onCursor={onCursor} />
        ) : (
          <p className="hint">Add two points or more to see the profile.</p>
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
