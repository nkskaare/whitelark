// The graphs under the time track (a point, a station, a route): the graph across the drawer at the width it gets, and
// beside it (or under it, on a phone and in the big footer) what it shows and its key. The point, station and route
// drawers give only their graph, their words and their key.
import type { ReactNode } from 'react';
import { useWidth } from './useWidth';
import './GraphDrawer.css';

/** One entry of a graph's key: a sample of how it is drawn, and what that means. */
export type KeyItem = {
  /** A line (solid, dotted for gusts, dashed for a forecast, thin grey for other models), a filled swatch in a colour,
   *  the blue of below 0 °C, the dark of measured values; none for an entry that is its own symbol ("↑ …"). */
  mark?: 'line' | 'dots' | 'dashed' | 'ghost' | 'frozen' | 'measured' | { color: string };
  text: string;
};

function Mark({ mark }: { mark: KeyItem['mark'] }) {
  if (!mark) return null;
  if (typeof mark === 'object') return <i className="sw" style={{ background: mark.color }} />;
  const line = { line: 'ln', dots: 'ln dots', dashed: 'ln fc', ghost: 'ln ghost' } as const;
  return <i className={mark in line ? line[mark as keyof typeof line] : `sw ${mark}`} />;
}

export function GraphDrawer({
  graph,
  note,
  readout,
  keys,
}: {
  /** The graph at the drawer's width (called once that is known), or what to say instead. */
  graph: (width: number) => ReactNode;
  /** What the graph shows: its place and source. Hidden in the phone's sheet, where the page says it. */
  note?: ReactNode;
  /** In place of the note: values at the touched spot. */
  readout?: ReactNode;
  keys: KeyItem[];
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  return (
    <>
      <div ref={ref} className="drawer-chart">
        {width > 0 && graph(width)}
      </div>
      <div className="drawer-side">
        {note && <div className="muted">{note}</div>}
        {readout && <div className="readout">{readout}</div>}
        <div className="key">
          {keys.map((k) => (
            <span key={k.text}>
              <Mark mark={k.mark} />
              {k.text}
            </span>
          ))}
        </div>
      </div>
    </>
  );
}
