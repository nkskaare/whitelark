// The main control: one instant drives every layer, the forecast day and (later) route timing.
// Past = history (hatched), future = forecast. Drag, click, arrow keys (shift = a day), or play. With history on, now
// is in the middle and the past gets narrower and coarser with age: the scale and its stops are core's timeScale.ts.
// Fine scrubbing, as on an iPhone: while dragging, move the finger up off the track and the arrow moves slower (half,
// a quarter, an eighth of the finger's movement), so an exact hour is easy to hit; back down, full speed again.
import { Button } from './Button';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  TbChevronLeft,
  TbChevronRight,
  TbClock,
  TbHistory,
  TbPlayerPauseFilled,
  TbPlayerPlayFilled,
} from 'react-icons/tb';
import type { TimeScale } from '@whitelark/core';
import { dragTicks } from './haptics';
import { TrackTicks } from './TrackTicks';
import { useWidth } from './useWidth';
import type { SunSeries } from '../sunHours';
import { useTime } from '../time';
import './TimeSlider.css';

const HOUR = 3600e3,
  DAY = 24 * HOUR;

/** Scrubbing speed by how far (px) the finger is above the track: [from, speed, what the label says]. */
const SCRUB: [number, number, string][] = [
  [160, 1 / 8, 'Fine'],
  [100, 1 / 4, '¼ speed'],
  [44, 1 / 2, '½ speed'],
];
const scrubRate = (up: number) => SCRUB.find(([from]) => up >= from) ?? null;

const fmtWhen = (t: number) =>
  new Date(t).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const fmtShort = (t: number) =>
  new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

function relative(t: number, now: number) {
  const h = Math.round((t - now) / HOUR);
  if (h === 0) return 'now';
  const sign = h > 0 ? '+' : '−',
    a = Math.abs(h);
  return a < 48 ? `${sign}${a} h` : `${sign}${Math.floor(a / 24)} d ${a % 24 ? `${a % 24} h` : ''}`.trim();
}

export function TimeSlider(props: {
  scale: TimeScale;
  /** Minutes count (the sun animation); else the track stops where its scale does (whole hours, coarser far back). The time itself comes from the store. */
  fine?: boolean;
  onTime: (t: number) => void;
  playing: boolean;
  onPlay: (on: boolean) => void;
  /** Hours summed by amount layers (shown as a bracket before the thumb), if one is active. */
  windowH?: number;
  /** One row: buttons, time and track side by side (the minimised footer). */
  compact?: boolean;
  /** Shown after the time on the one-line row (compact): the picked point's avalanche danger. */
  badge?: ReactNode;
  /** Snap to this step instead of the scale's stops (the sun animation's minutes). */
  step?: number;
  /** Play is driven from outside (the sun animation, paced by drawing): no timer here. */
  paced?: boolean;
  /** Sun at a point through time: a strip of colour along the track. */
  sun?: SunSeries & { where: string };
}) {
  // The time from the store (time.ts), at once: the track never waits for the rest of the app.
  const exact = useTime();
  const { scale } = props;
  const { start, end, now, forecastStart } = scale.range;
  const inRange = Math.min(end, Math.max(start, exact));
  const p = { ...props, time: props.fine ? inRange : Math.floor(inRange / HOUR) * HOUR };
  const [track, trackW] = useWidth<HTMLDivElement>();
  const pct = (t: number) => `${scale.at(t) * 100}%`;
  const { step } = p;
  const clamp = (t: number) => (step ? Math.min(end, Math.max(start, Math.round(t / step) * step)) : scale.snap(t));
  const set = (t: number) => p.onTime(clamp(t));
  /** To the stop before or after, or a whole day. */
  const move = (dir: 1 | -1, day: boolean) => (day ? set(p.time + dir * DAY) : p.onTime(scale.next(p.time, dir)));
  // Dragging: the thumb, the arrow and the time label follow the finger at once (this component's own state); the
  // time in the store, which the map follows, changes at most once a frame, so a slow map never holds the thumb back.
  const [drag, setDrag] = useState<number>();
  const dragging = useRef(false);
  // The drag's own place along the track (0 to 1; the thumb shows the stop nearest to it), and where the finger was last.
  const scrub = useRef({ x: 0, at: 0 });
  // Slower than the finger: the label over the arrow ("½ speed"); none at full speed.
  const [rate, setRate] = useState<string | null>(null);
  const pending = useRef<number | undefined>(undefined);
  const frame = useRef(0);
  const flush = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    if (pending.current !== undefined) p.onTime(pending.current);
    pending.current = undefined;
  };
  const dragTo = (t: number) => {
    const c = clamp(t);
    dragTicks.move(c);
    setDrag(c);
    pending.current = c;
    if (!frame.current) frame.current = requestAnimationFrame(flush);
  };
  // When the finger lifts, the last time goes to the store first, so the thumb never jumps back.
  const endDrag = () => {
    dragging.current = false;
    dragTicks.end();
    flush();
    setDrag(undefined);
    setRate(null);
  };
  const shownTime = drag ?? p.time;

  const fromX = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return (clientX - r.left) / r.width;
  };

  // Play: a step per tick; stop at the end. (Paced play is driven from outside.)
  const time = useRef(p.time);
  time.current = p.time;
  useEffect(() => {
    if (!p.playing || p.paced) return;
    const id = setInterval(() => {
      if (time.current >= end) return p.onPlay(false);
      p.onTime(scale.next(time.current, 1));
    }, 350);
    return () => clearInterval(id);
  }, [p.playing, p.paced, scale]);

  // Local midnights, for the day labels.
  const days: number[] = [];
  for (let d = new Date(start); d.getTime() <= end; d.setDate(d.getDate() + 1)) {
    d.setHours(0, 0, 0, 0);
    if (d.getTime() >= start) days.push(d.getTime());
  }
  const labelled = dayLabels(days, scale, trackW || 600);

  const past = shownTime < forecastStart;
  const play = (
    <Button small className="play" label={p.playing ? 'Pause' : 'Play'} onClick={() => p.onPlay(!p.playing)}>
      {p.playing ? <TbPlayerPauseFilled /> : <TbPlayerPlayFilled />}
    </Button>
  );
  // The time is also the way back to now (N on a keyboard): a tap on it. Its tooltip says how far from now it is.
  const when = (text: string) => (
    <button
      type="button"
      className="when"
      onClick={() => set(now)}
      title={`${fmtWhen(shownTime)}${Math.round((p.time - now) / HOUR) ? ` (${relative(p.time, now)} from now): tap to go to now` : ': now'}`}
    >
      {text}
    </button>
  );
  const src = (
    <span className="src" title={past ? 'History: observed and analysed' : 'Forecast'}>
      {past ? <TbHistory size={16} /> : <TbClock size={16} />}
    </span>
  );

  // The track runs along the footer's top edge: its line is the footer's border.
  const trackEl = (
    <div
      ref={track}
      className="track"
      tabIndex={0}
      role="slider"
      aria-valuemin={start}
      aria-valuemax={end}
      aria-valuenow={shownTime}
      aria-valuetext={fmtWhen(shownTime)}
      onPointerDown={(e) => {
        // Capture keeps the drag when the finger leaves the track; a synthetic pointer (the performance check) has none.
        try {
          track.current!.setPointerCapture(e.pointerId);
        } catch {
          /* not a real pointer */
        }
        dragging.current = true;
        dragTicks.start(shownTime);
        scrub.current = { x: e.clientX, at: fromX(e.clientX) };
        dragTo(scale.time(scrub.current.at));
      }}
      onPointerMove={(e) => {
        if (!dragging.current) return;
        // The arrow moves by the finger's movement times the speed, from where it is: slowing down or speeding up
        // never makes it jump.
        const r = track.current!.getBoundingClientRect();
        const slow = scrubRate(r.top - e.clientY);
        const s = scrub.current;
        s.at = Math.min(1, Math.max(0, s.at + ((e.clientX - s.x) / r.width) * (slow?.[1] ?? 1)));
        s.x = e.clientX;
        setRate(slow?.[2] ?? null);
        dragTo(scale.time(s.at));
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') move(-1, e.shiftKey);
        else if (e.key === 'ArrowRight') move(1, e.shiftKey);
        else if (e.key === 'Home') set(start);
        else if (e.key === 'End') set(end);
        else if (e.key === ' ') p.onPlay(!p.playing);
        else return;
        e.preventDefault();
      }}
    >
      <div className="past" style={{ left: 0, width: pct(forecastStart) }} />
      {p.sun && <SunStrip s={p.sun} scale={scale} width={trackW} />}
      <TrackTicks scale={scale} width={trackW} />
      {days
        .filter((d) => labelled.has(d))
        .map((d) => (
          <div key={d} className="daylbl" style={{ left: pct(d + DAY / 2) }}>
            {new Date(d).toLocaleDateString('en-GB', { weekday: 'narrow', day: 'numeric' })}
          </div>
        ))}
      {p.windowH &&
        (() => {
          // Positive: the hours before the time; negative: the hours after it.
          const a = Math.max(start, Math.min(shownTime, shownTime - p.windowH * HOUR)),
            b = Math.min(end, Math.max(shownTime, shownTime - p.windowH * HOUR));
          return <div className="win" style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }} />;
        })()}
      <div className="now" style={{ left: pct(now) }} title="Now" />
      <div className="thumb" style={{ left: pct(shownTime) }} />
      {rate && drag !== undefined && (
        <div className="scrub-rate" style={{ left: pct(shownTime) }}>
          {rate}
        </div>
      )}
    </div>
  );

  return (
    <div className={p.compact ? 'timebar compact' : 'timebar'}>
      {p.compact ? (
        <>
          {play}
          {when(fmtShort(shownTime))}
          {p.badge}
          {trackEl}
          {src}
        </>
      ) : (
        <>
          {trackEl}
          <div className="top">
            {play}
            <Button
              small
              icon={TbChevronLeft}
              className="step"
              label="A step back (shift: a day)"
              onClick={(e) => move(-1, e.shiftKey)}
            />
            <Button
              small
              icon={TbChevronRight}
              className="step"
              label="A step on (shift: a day)"
              onClick={(e) => move(1, e.shiftKey)}
            />
            {when(fmtWhen(shownTime))}
            {src}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The days to label, so that labels never touch: counted from now both ways, as days get narrower further back. A
 * label ("M 30") needs about 34 px, centred on its day's noon, and may not stick out past the track's ends (on a phone
 * that widens the page).
 */
function dayLabels(days: number[], scale: TimeScale, width: number): Set<number> {
  const LABEL = 34;
  const out = new Set<number>();
  const px = (d: number) => scale.at(d + DAY / 2) * width;
  const today = Math.max(0, days.filter((d) => d <= scale.range.now).length - 1);
  const add = (some: number[]) => {
    let last = out.size ? px(days[today]) : -Infinity;
    for (const d of some) {
      const x = px(d);
      if (x < LABEL / 2 || x > width - LABEL / 2 || Math.abs(x - last) < LABEL) continue;
      out.add(d);
      last = x;
    }
  };
  add(days.slice(today));
  add(days.slice(0, today).reverse());
  return out;
}

/** The sun at a point, every 10 minutes, as one row of pixels along the track, each the colour at its own time. */
function SunStrip({ s, scale, width }: { s: SunSeries & { where: string }; scale: TimeScale; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const w = Math.max(1, Math.round(width));
    c.width = w;
    c.height = 1;
    const img = new ImageData(w, 1);
    // Scale colours are made to lie over terrain; on the footer they need more body.
    for (let i = 0; i < w; i++) {
      const colour = s.colours[Math.floor((scale.time((i + 0.5) / w) - s.start) / s.step)];
      if (colour) img.data.set([colour[0], colour[1], colour[2], Math.min(255, colour[3] * 2)], 4 * i);
    }
    c.getContext('2d')!.putImageData(img, 0, 0);
  }, [s, scale, width]);
  return (
    <canvas
      ref={ref}
      className="sunstrip"
      style={{ left: 0, width: '100%' }}
      title={`Sun ${s.where}: blue facing away, violet behind terrain, amber in sun; faded under cloud.`}
    />
  );
}
