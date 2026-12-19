// The altitude band of the 3D wind: a vertical slider on the map's right edge, high up top, with a handle for the
// lowest and the highest altitude shown. Snaps to the altitudes wind is drawn at. Drag a handle, or the band between
// them to move both; arrow keys on a focused handle step it.
//
// Minimal, with no panel (design F, the mockups of 2026-12-10): a solid line between the two ends, a dashed line
// outside them, a small dot at every other altitude, and the ends as circles with their altitude in km.
import { useRef } from 'react';
import { ALOFT_ALTITUDES } from '../windAloft';
import './AltitudeBand.css';

const STOPS = ALOFT_ALTITUDES;

export function AltitudeBand({
  lo,
  hi,
  onChange,
  shown = true,
}: {
  lo: number;
  hi: number;
  onChange: (b: { lo: number; hi: number }) => void;
  /** Fading in (true) or out (false): see useFade. */
  shown?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  // Index of the stop at or inside each end (the stored band may be wider than the stops: 0–6000 is "everything").
  const li = Math.max(
    0,
    STOPS.findIndex((z) => z >= lo),
  );
  const hiI = Math.max(li, STOPS.filter((z) => z <= hi).length - 1);
  // Positions in % of the track: it shrinks to the room left above the footer (styles.css .alt-band).
  const y = (i: number) => 100 - (i / (STOPS.length - 1)) * 100;
  const pc = (v: number) => `${v}%`;
  const at = (clientY: number) => {
    const r = track.current!.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (r.bottom - clientY) / r.height)) * (STOPS.length - 1));
  };
  const set = (a: number, b: number) => onChange({ lo: STOPS[Math.min(a, b)], hi: STOPS[Math.max(a, b)] });

  const drag = (which: 'lo' | 'hi' | 'band') => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const start = at(e.clientY),
      l0 = li,
      h0 = hiI;
    const move = (ev: PointerEvent) => {
      const i = at(ev.clientY);
      if (which === 'lo') set(Math.min(i, h0), h0);
      else if (which === 'hi') set(l0, Math.max(i, l0));
      else {
        const d = Math.max(-l0, Math.min(STOPS.length - 1 - h0, i - start));
        set(l0 + d, h0 + d);
      }
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  const key = (which: 'lo' | 'hi') => (e: React.KeyboardEvent) => {
    const d =
      e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    if (which === 'lo') set(Math.max(0, Math.min(hiI, li + d)), hiI);
    else set(li, Math.min(STOPS.length - 1, Math.max(li, hiI + d)));
  };
  const handle = (which: 'lo' | 'hi', i: number) => (
    <div
      className={`alt-handle ${which}`}
      style={{ top: pc(y(i)) }}
      role="slider"
      tabIndex={0}
      aria-label={which === 'lo' ? 'Lowest altitude shown' : 'Highest altitude shown'}
      aria-orientation="vertical"
      aria-valuemin={STOPS[0]}
      aria-valuemax={STOPS[STOPS.length - 1]}
      aria-valuenow={STOPS[i]}
      aria-valuetext={`${STOPS[i] / 1000} km`}
      onPointerDown={drag(which)}
      onKeyDown={key(which)}
    >
      {STOPS[i] / 1000}
    </div>
  );

  return (
    <div
      className={`alt-band fade ${shown ? 'shown' : ''}`}
      title="Altitude band of the wind aloft"
      aria-hidden={!shown}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="alt-track"
        ref={track}
        onPointerDown={(e) => {
          const i = at(e.clientY);
          if (Math.abs(i - li) <= Math.abs(i - hiI)) set(i, hiI);
          else set(li, i);
        }}
      >
        <div
          className="alt-range"
          style={{ top: pc(y(hiI)), height: pc(y(li) - y(hiI)) }}
          onPointerDown={drag('band')}
        />
        {STOPS.map((z, i) => i !== li && i !== hiI && <span key={z} className="alt-dot" style={{ top: pc(y(i)) }} />)}
        {handle('lo', li)}
        {handle('hi', hiI)}
      </div>
      <span className="alt-unit">km</span>
    </div>
  );
}
