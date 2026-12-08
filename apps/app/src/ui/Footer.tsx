// The footer along the bottom: the time slider, the legend in the right corner, and a drawer under them with the
// graphs for the picked point or route, on the full width. Three heights: min (one line), normal, open (drawer).
// Drag the handle up or down (on a phone: swipe up for more), or use the buttons.
import { useRef, type ReactNode } from 'react';
import { TbChartLine, TbChevronDown, TbChevronUp } from 'react-icons/tb';

export type FooterMode = 'min' | 'normal' | 'open';
const ORDER: FooterMode[] = ['min', 'normal', 'open'];

export function Footer({ mode, onMode, slider, legend, drawer }: {
  mode: FooterMode;
  onMode: (m: FooterMode) => void;
  /** The time slider, given whether it should be one line, and the footer's buttons to put in its top row. */
  slider: (compact: boolean, tools: ReactNode) => ReactNode;
  legend: ReactNode;
  /** The graphs, when a point or route is picked: [chart, side column]. */
  drawer?: ReactNode;
}) {
  const top = drawer ? 'open' : 'normal';
  const shown: FooterMode = mode === 'open' && !drawer ? 'normal' : mode;
  const go = (d: 1 | -1) => onMode(ORDER[Math.min(ORDER.indexOf(top), Math.max(0, ORDER.indexOf(shown) + d))]);
  const drag = useRef<number | null>(null);

  const tools = (
    <span className="footer-tools">
      {drawer && (
        <button className={`ib small ${shown === 'open' ? 'on' : ''}`} aria-pressed={shown === 'open'}
          title={shown === 'open' ? 'Hide the graphs' : 'Graphs for the picked point or route'}
          onClick={() => onMode(shown === 'open' ? 'normal' : 'open')}><TbChartLine /></button>
      )}
      {shown === 'min'
        ? <button className="ib small" title="Bigger" onClick={() => onMode('normal')}><TbChevronUp /></button>
        : <button className="ib small" title="Smaller" onClick={() => onMode('min')}><TbChevronDown /></button>}
    </span>
  );

  return (
    <footer className={`panel footer ${shown}`}>
      <div className="grab" title="Drag up for more, down for less" role="separator" aria-orientation="horizontal"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = e.clientY; }}
        onPointerUp={(e) => {
          const dy = e.clientY - (drag.current ?? e.clientY);
          drag.current = null;
          if (dy < -24) go(1);
          else if (dy > 24) go(-1);
          else onMode(shown === top ? 'min' : ORDER[ORDER.indexOf(shown) + 1]);
        }}>
        <i />
      </div>
      <div className="footer-time">{slider(shown === 'min', tools)}</div>
      <div className="footer-legend">{legend}</div>
      {shown === 'open' && drawer}
    </footer>
  );
}
