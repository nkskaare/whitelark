// One value on a card, the same everywhere (point card, station card), always on one line:
//
//   icon · swatch · value unit · details (small, grey) · note at the right
//
// The swatch is the layer's colour for that amount (UI principle 3), empty where no colour scale applies. Details are
// the small additions some values need, each from its own prop so they read alike everywhere:
//   gust       wind: the gusts, "· 7"
//   direction  wind: an arrow where it blows to
//   accum      totals: "· Σ 24 h" (before or after the time: the time track's bracket shows which)
//   diff       a height against the point's own: "· +120 m" above it, "· −40 m" below
//   details    anything else, already worded ("· in cloud")
// Each detail follows a small dot (styles.css); the tooltips say what they are.
import type { ReactNode } from 'react';
import type { IconType } from 'react-icons';
import { TbArrowNarrowUp } from 'react-icons/tb';
import './ValueCell.css';

const MINUS = '−';
/** "+120 m" / "−40 m": a height difference, rounded to metres. */
export const fmtDiff = (m: number, unit = 'm') => `${m >= 0 ? '+' : MINUS}${Math.abs(Math.round(m))} ${unit}`;

export function ValueCell({
  icon: Icon,
  label,
  color,
  value,
  digits = 0,
  text,
  unit,
  gust,
  direction,
  accum,
  diff,
  details,
  note,
  className = '',
}: {
  icon: IconType;
  /** Tooltip: what the value is. */
  label: string;
  /** The swatch's CSS colour; undefined: an empty swatch (a value without colour), null: no swatch at all. */
  color?: string | null;
  /** The number (or a ready-made figure such as "4.2"); missing or not finite shows "–". */
  value?: number | string;
  digits?: number;
  /** Words instead of a number (e.g. "no low cloud"), shown small. */
  text?: string;
  unit?: string;
  gust?: number;
  /** Degrees the wind blows towards (0 = north). */
  direction?: number;
  /** The span a total is over, worded: "24 h", "3 d". */
  accum?: string;
  /** Against the point's height, in metres: positive above it. */
  diff?: number;
  details?: ReactNode;
  /** At the right: an age (3 h ago). */
  note?: ReactNode;
  className?: string;
}) {
  const ok = typeof value === 'string' ? value !== '' : value != null && Number.isFinite(value);
  const fin = (v?: number): v is number => v != null && Number.isFinite(v);
  return (
    <div className={`val ${className}`} title={label}>
      <Icon className="vi" />
      {color !== null && <span className="swatch" style={{ background: ok ? color : undefined }} />}
      {text && !ok ? (
        <span className="vt">{text}</span>
      ) : (
        <>
          <b>{!ok ? '–' : typeof value === 'number' ? value.toFixed(digits) : value}</b>
          {unit && <span className="u">{unit}</span>}
        </>
      )}
      {ok && fin(gust) && (
        <span className="d" title={`Gusts ${gust.toFixed(0)}`}>
          {gust.toFixed(0)}
        </span>
      )}
      {ok && fin(direction) && (
        <TbArrowNarrowUp
          className="dir"
          aria-label="Where it blows to"
          style={{ transform: `rotate(${direction}deg)` }}
        />
      )}
      {accum && (
        <span className="d" title={`Total over the ${accum}`}>
          Σ {accum}
        </span>
      )}
      {ok && fin(diff) && (
        <span className="d" title={diff >= 0 ? 'Above this point' : 'Below this point'}>
          {fmtDiff(diff)}
        </span>
      )}
      {details && <span className="d">{details}</span>}
      {note && <span className="rel">{note}</span>}
    </div>
  );
}
