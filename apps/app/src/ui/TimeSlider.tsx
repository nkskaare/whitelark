// The main control: one instant drives every layer, the forecast day and (later) route timing.
// Past = history (hatched), future = forecast. Drag, click, arrow keys (shift = a day), or play.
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
import type { TimeRange } from '@whitelark/core';
import { useWidth } from './useWidth';
import type { SunSeries } from '../sunHours';
import { useTime } from '../time';
import './TimeSlider.css';

const HOUR = 3600e3;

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
  range: TimeRange;
  /** Minutes count (the sun animation); else the track shows whole hours. The time itself comes from the store. */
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
  /** Snap and play step (default an hour). */
  step?: number;
  /** Play is driven from outside (the sun animation, paced by drawing): no timer here. */
  paced?: boolean;
  /** Sun at a point through time: a strip of colour along the track. */
  sun?: SunSeries & { where: string };
}) {
  // The time from the store (time.ts), at once: the track never waits for the rest of the app.
  const exact = useTime();
  const { start, end, now, forecastStart } = props.range;
  const inRange = Math.min(end, Math.max(start, exact));
  const p = { ...props, time: props.fine ? inRange : Math.floor(inRange / HOUR) * HOUR };
  const [track, trackW] = useWidth<HTMLDivElement>();
  const pct = (t: number) => `${((t - start) / (end - start)) * 100}%`;
  const step = p.step ?? HOUR;
  const clamp = (t: number) => Math.min(end, Math.max(start, Math.round(t / step) * step));
  const set = (t: number) => p.onTime(clamp(t));
  // Dragging: the thumb, the arrow and the time label follow the finger at once (this component's own state); the
  // time in the store, which the map follows, changes at most once a frame, so a slow map never holds the thumb back.
  const [drag, setDrag] = useState<number>();
  const dragging = useRef(false);
  // The drag's own time, unrounded (the thumb shows it rounded to the step), and where the finger was last.
  const scrub = useRef({ x: 0, raw: 0 });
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
    setDrag(c);
    pending.current = c;
    if (!frame.current) frame.current = requestAnimationFrame(flush);
  };
  // When the finger lifts, the last time goes to the store first, so the thumb never jumps back.
  const endDrag = () => {
    dragging.current = false;
    flush();
    setDrag(undefined);
    setRate(null);
  };
  const shownTime = drag ?? p.time;

  const fromX = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    return start + ((clientX - r.left) / r.width) * (end - start);
  };

  // Play: a step per tick; stop at the end. (Paced play is driven from outside.)
  const time = useRef(p.time);
  time.current = p.time;
  useEffect(() => {
    if (!p.playing || p.paced) return;
    const id = setInterval(() => {
      if (time.current >= end) return p.onPlay(false);
      p.onTime(clamp(time.current + step));
    }, 350);
    return () => clearInterval(id);
  }, [p.playing, p.paced, end, step]);

  // Local midnights for ticks and labels.
  const days: number[] = [];
  for (let d = new Date(start); d.getTime() <= end; d.setDate(d.getDate() + 1)) {
    d.setHours(0, 0, 0, 0);
    if (d.getTime() >= start) days.push(d.getTime());
  }
  // Thin out day labels so they never touch: a label ("M 30") needs ~34 px.
  const dayPx = (trackW || 600) / ((end - start) / (24 * HOUR));
  const labelEvery = Math.max(1, Math.ceil(34 / dayPx));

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
        scrub.current = { x: e.clientX, raw: fromX(e.clientX) };
        dragTo(scrub.current.raw);
      }}
      onPointerMove={(e) => {
        if (!dragging.current) return;
        // The arrow moves by the finger's movement times the speed, from where it is: slowing down or speeding up
        // never makes it jump.
        const r = track.current!.getBoundingClientRect();
        const slow = scrubRate(r.top - e.clientY);
        const s = scrub.current;
        s.raw = Math.min(
          end,
          Math.max(start, s.raw + ((e.clientX - s.x) / r.width) * (end - start) * (slow?.[1] ?? 1)),
        );
        s.x = e.clientX;
        setRate(slow?.[2] ?? null);
        dragTo(s.raw);
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={(e) => {
        const step = (e.shiftKey ? 24 : 1) * HOUR;
        if (e.key === 'ArrowLeft') set(p.time - step);
        else if (e.key === 'ArrowRight') set(p.time + step);
        else if (e.key === 'Home') set(start);
        else if (e.key === 'End') set(end);
        else if (e.key === ' ') p.onPlay(!p.playing);
        else return;
        e.preventDefault();
      }}
    >
      <div className="past" style={{ left: 0, width: pct(forecastStart) }} />
      {p.sun && (
        <SunStrip
          s={p.sun}
          left={pct(p.sun.start)}
          width={`${((p.sun.colours.length * p.sun.step) / (end - start)) * 100}%`}
        />
      )}
      {days.map((d, i) => (
        <div key={d}>
          <div className={`tick ${new Date(d).getDay() === 1 ? 'major' : ''}`} style={{ left: pct(d) }} />
          {/* Centred on its noon: only a day that is all on the track, so the last one doesn't stick out past the
              edge (on a phone that widens the page). */}
          {i % labelEvery === 0 && d + 24 * HOUR <= end && (
            <div className="daylbl" style={{ left: pct(d + 12 * HOUR) }}>
              {new Date(d).toLocaleDateString('en-GB', { weekday: 'narrow', day: 'numeric' })}
            </div>
          )}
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
              label="−1 h (shift: −1 day)"
              onClick={(e) => set(p.time - (e.shiftKey ? 24 : 1) * HOUR)}
            />
            <Button
              small
              icon={TbChevronRight}
              className="step"
              label="+1 h (shift: +1 day)"
              onClick={(e) => set(p.time + (e.shiftKey ? 24 : 1) * HOUR)}
            />
            {when(fmtWhen(shownTime))}
            {src}
          </div>
        </>
      )}
    </div>
  );
}

/** The sun at a point, every 10 minutes, as one row of pixels stretched along the track. */
function SunStrip({ s, left, width }: { s: SunSeries & { where: string }; left: string; width: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    c.width = s.colours.length;
    c.height = 1;
    const img = new ImageData(s.colours.length, 1);
    // Scale colours are made to lie over terrain; on the footer they need more body.
    s.colours.forEach(([r, g, b, a], i) => img.data.set([r, g, b, Math.min(255, a * 2)], 4 * i));
    c.getContext('2d')!.putImageData(img, 0, 0);
  }, [s]);
  return (
    <canvas
      ref={ref}
      className="sunstrip"
      style={{ left, width }}
      title={`Sun ${s.where}: blue facing away, violet behind terrain, amber in sun; faded under cloud.`}
    />
  );
}
