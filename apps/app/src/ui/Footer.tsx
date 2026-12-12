// The footer along the bottom: the time track on its top edge, the legend on the right, and a drawer under them
// with the graphs for the picked point or route, on the full width. Three heights: min (one thin line), normal,
// open (drawer). One button at the right end sizes the whole footer. It is also a bottom sheet: drag its handle (on a
// phone) or its background up or down, it follows the finger, and snaps to the next height when let go.
import { Button } from './Button';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { TbChartLine, TbChevronDown, TbChevronUp } from 'react-icons/tb';

export type FooterMode = 'min' | 'normal' | 'open';
const ORDER: FooterMode[] = ['min', 'normal', 'open'];

/** The next height for "bigger" / "smaller", given whether there are graphs to show. */
export function stepFooter(mode: FooterMode, d: 1 | -1, hasDrawer: boolean): FooterMode {
  const top = hasDrawer ? 2 : 1;
  const shown = mode === 'open' && !hasDrawer ? 1 : ORDER.indexOf(mode);
  return ORDER[Math.min(top, Math.max(0, shown + d))];
}

/** A drag shorter than this (px) is a tap; longer, the sheet follows the finger. */
const SLOP = 6;
/** A drag this far (px) changes the height by one step on release; each further 200 px, one more. */
const SNAP = 36, MORE = 200;

export function Footer({ mode, onMode, slider, legend, drawer, card }: {
  mode: FooterMode;
  onMode: (m: FooterMode) => void;
  /** The time slider, given whether it should be one line. */
  slider: (compact: boolean) => ReactNode;
  legend: ReactNode;
  /** The graphs, when a point or route is picked: [chart, side column]. */
  drawer?: ReactNode;
  /**
   * Phone only: the picked thing's pages (point, station, observation, route; ui/SheetPages), under the time track,
   * given whether the sheet is small (then only their tabs). The sheet reads from the top: time track, pages, and the
   * legend on one line at its foot. Its graphs are one of the pages, so there is no drawer then.
   */
  card?: (small: boolean) => ReactNode;
}) {
  const shown: FooterMode = mode === 'open' && !drawer ? 'normal' : mode;
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; h: number; moved: boolean; handle: boolean } | null>(null);
  // While dragging: the sheet's height under the finger, and which content it shows (growing reveals the next height's
  // content, clipped). After release: the height it was let go at, to slide from there to its new height.
  const [live, setLive] = useState<{ h: number; mode: FooterMode } | null>(null);
  const [settleFrom, setSettleFrom] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (settleFrom === null || !el) return;
    const to = el.getBoundingClientRect().height;
    const done = () => { el.style.height = ''; el.style.overflow = ''; el.style.transition = ''; };
    el.style.overflow = 'hidden';
    el.style.height = `${settleFrom}px`;
    el.getBoundingClientRect(); // start from there
    el.style.transition = 'height .18s ease-out';
    el.style.height = `${to}px`;
    // Not a cleanup: clearing settleFrom re-runs this effect, and the slide must still finish.
    setTimeout(done, 260);
    setSettleFrom(null);
  }, [settleFrom]);

  const content: FooterMode = live?.mode ?? shown;
  return (
    <footer ref={ref} className={`panel footer ${content} ${live ? 'dragging' : ''}`}
      style={live ? { height: live.h, overflow: 'hidden' } : undefined}
      // Drag on the handle or the footer's own background (not on the track, a button or the graphs).
      onPointerDown={(e) => {
        const t = e.target as HTMLElement;
        if (!t.closest('.sheet-handle') && t.closest('button, .track, input, select, svg.chart, .drawer-chart, .drawer-side, .footer-card')) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, h: e.currentTarget.getBoundingClientRect().height, moved: false, handle: !!t.closest('.sheet-handle') };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.abs(dy) < SLOP) return;
        d.moved = true;
        const h = Math.min(window.innerHeight * 0.85, Math.max(32, d.h - dy));
        setLive({ h, mode: dy < 0 ? stepFooter(shown, 1, !!drawer) : shown });
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        const dy = e.clientY - d.y;
        if (!d.moved) {
          // A tap on the handle: between the slim and the normal height. Where the press began, not the release's
          // target: the pointer is captured by the footer, so the release lands on the footer itself.
          if (d.handle) onMode(shown === 'min' ? 'normal' : 'min');
          return;
        }
        const from = live?.h ?? d.h;
        setLive(null);
        let next = shown;
        const steps = Math.abs(dy) < SNAP ? 0 : 1 + Math.floor(Math.abs(dy) / MORE);
        for (let k = 0; k < steps; k++) next = stepFooter(next, dy < 0 ? 1 : -1, !!drawer);
        if (next !== mode) onMode(next);
        setSettleFrom(from);
      }}
      onPointerCancel={() => { drag.current = null; setLive(null); }}>
      <div className="sheet-handle" title="Drag up or down, or tap, to size the footer" aria-hidden="true"><i /></div>
      <div className="footer-time">{slider(content === 'min')}</div>
      {card && <div className={`footer-card ${content}`}>{card(content === 'min')}</div>}
      <div className="footer-legend">{legend}</div>
      <div className="footer-tools">
        {/* The graphs button first: the arrow stays rightmost whatever is shown. On a phone both are hidden: the sheet's
            handle sizes the footer, and the time row gets the full width. */}
        {drawer && content !== 'min' && (
          <Button small icon={TbChartLine} on={content === 'open'} label={content === 'open' ? 'Hide the graphs (G)' : 'Graphs for the picked point or route (G)'} onClick={() => onMode(content === 'open' ? 'normal' : 'open')} />
        )}
        {content === 'min'
          ? <Button small icon={TbChevronUp} className="fold" label="Bigger (F)" onClick={() => onMode('normal')} />
          : <Button small icon={TbChevronDown} className="fold" label="Smaller (F)" onClick={() => onMode('min')} />}
      </div>
      {content === 'open' && drawer}
    </footer>
  );
}
