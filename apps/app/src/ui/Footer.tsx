// The footer along the bottom: the time track on its top edge, the legend on the right, and a drawer under them
// with the graphs for the picked point or route, on the full width. Three heights: min (one thin line), normal,
// open (drawer). One button at the right end sizes the whole footer; or drag the footer up or down (phone: swipe).
import { useRef, type ReactNode } from 'react';
import { TbChartLine, TbChevronDown, TbChevronUp } from 'react-icons/tb';

export type FooterMode = 'min' | 'normal' | 'open';
const ORDER: FooterMode[] = ['min', 'normal', 'open'];

/** The next height for "bigger" / "smaller", given whether there are graphs to show. */
export function stepFooter(mode: FooterMode, d: 1 | -1, hasDrawer: boolean): FooterMode {
  const top = hasDrawer ? 2 : 1;
  const shown = mode === 'open' && !hasDrawer ? 1 : ORDER.indexOf(mode);
  return ORDER[Math.min(top, Math.max(0, shown + d))];
}

export function Footer({ mode, onMode, slider, legend, drawer }: {
  mode: FooterMode;
  onMode: (m: FooterMode) => void;
  /** The time slider, given whether it should be one line. */
  slider: (compact: boolean) => ReactNode;
  legend: ReactNode;
  /** The graphs, when a point or route is picked: [chart, side column]. */
  drawer?: ReactNode;
}) {
  const shown: FooterMode = mode === 'open' && !drawer ? 'normal' : mode;
  const drag = useRef<number | null>(null);

  return (
    <footer className={`panel footer ${shown}`}
      // Drag on the footer's own background (not on the track or a button): up for more, down for less.
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button, .track, input, select, svg.chart, .drawer-chart')) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = e.clientY;
      }}
      onPointerUp={(e) => {
        if (drag.current === null) return;
        const dy = e.clientY - drag.current;
        drag.current = null;
        if (Math.abs(dy) > 24) onMode(stepFooter(shown, dy < 0 ? 1 : -1, !!drawer));
      }}>
      <div className="footer-time">{slider(shown === 'min')}</div>
      <div className="footer-legend">{legend}</div>
      <div className="footer-tools">
        {/* The graphs button first: the arrow stays rightmost whatever is shown. */}
        {drawer && shown !== 'min' && (
          <button className={`ib small ${shown === 'open' ? 'on' : ''}`} aria-pressed={shown === 'open'}
            title={shown === 'open' ? 'Hide the graphs (G)' : 'Graphs for the picked point or route (G)'}
            onClick={() => onMode(shown === 'open' ? 'normal' : 'open')}><TbChartLine /></button>
        )}
        {shown === 'min'
          ? <button className="ib small" title="Bigger (F)" onClick={() => onMode('normal')}><TbChevronUp /></button>
          : <button className="ib small" title="Smaller (F)" onClick={() => onMode('min')}><TbChevronDown /></button>}
      </div>
      {shown === 'open' && drawer}
    </footer>
  );
}
