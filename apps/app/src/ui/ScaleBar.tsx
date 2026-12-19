// One colour bar, the same everywhere (the legend, its details, the settings): an icon, a label at each end, the
// bar, a unit and an "i" helper, each in its own slot. Put rows in a `.scalebars` box and every bar in it starts and
// ends at the same place, however long the labels: the slots line up as columns (CSS subgrid). On its own a row
// lays out the same slots by itself.
//
// The bar is made of parts, side by side:
// - a box: one colour, with or without a label (classes: slope 27/30/35°, danger 1–5, aspects N…NW);
// - a gradient: colours from start to end, with any in between (start, middle, end for one step of a scale).
// Either can be wider than the others (`weight`).
import type { ReactNode } from 'react';
import type { IconType } from 'react-icons';
import { InfoTip } from './InfoTip';
import './ScaleBar.css';

export type BarPart =
  | { color: string; label?: ReactNode; weight?: number; title?: string }
  | { gradient: string[]; weight?: number; title?: string };

/** Black or white text, whichever reads on this colour (painted over white, as bars are). */
export function inkOn(css: string): string {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(css.trim()) ?? /^#([0-9a-f]{3})$/i.exec(css.trim());
  let r = 255,
    g = 255,
    b = 255,
    a = 1;
  if (m && m[1].length === 6) {
    [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    a = m[2] ? parseInt(m[2], 16) / 255 : 1;
  } else if (m) [r, g, b] = [0, 1, 2].map((i) => parseInt(m[1][i] + m[1][i], 16));
  else {
    const n = /rgba?\(([^)]+)\)/.exec(css)?.[1].split(',').map(Number);
    if (n) {
      [r, g, b] = n;
      a = n[3] ?? 1;
    }
  }
  const mix = (c: number) => (c * a + 255 * (1 - a)) / 255;
  const lum = 0.2126 * mix(r) + 0.7152 * mix(g) + 0.0722 * mix(b);
  return lum < 0.45 ? '#fff' : '#000';
}

export function ScaleBar({
  icon: Icon,
  title,
  start,
  end,
  unit,
  info,
  parts,
  ticks,
  className,
}: {
  icon?: IconType;
  /** Hover text for the whole row. */
  title?: string;
  /** Labels at the bar's ends (e.g. −30 and 30). */
  start?: ReactNode;
  end?: ReactNode;
  unit?: ReactNode;
  /** A longer explanation, behind an "i". */
  info?: ReactNode;
  parts: BarPart[];
  /** Labels under the bar, spread from end to end (the full legend). */
  ticks?: ReactNode[];
  className?: string;
}) {
  return (
    <div className={`sbar ${className ?? ''}`} title={title}>
      <span className="sb-icon">{Icon && <Icon size={15} />}</span>
      <span className="sb-start">{start}</span>
      <div className="sb-bar">
        {parts.map((p, i) =>
          'gradient' in p ? (
            <span
              key={i}
              className="grad"
              title={p.title}
              style={{
                flex: p.weight ?? 1,
                background: `linear-gradient(to right, ${p.gradient.length === 1 ? `${p.gradient[0]}, ${p.gradient[0]}` : p.gradient.join(', ')}), #fff`,
              }}
            />
          ) : (
            <span
              key={i}
              className="box"
              title={p.title}
              style={{
                flex: p.weight ?? 1,
                background: `linear-gradient(${p.color}, ${p.color}), #fff`,
                color: inkOn(p.color),
              }}
            >
              {p.label}
            </span>
          ),
        )}
      </div>
      <span className="sb-end">{end}</span>
      <span className="sb-unit">{unit}</span>
      <span className="sb-info">{info && <InfoTip>{info}</InfoTip>}</span>
      {ticks && (
        <div className="sb-ticks">
          {ticks.map((t, i) => (
            <span key={i}>{t}</span>
          ))}
        </div>
      )}
    </div>
  );
}
