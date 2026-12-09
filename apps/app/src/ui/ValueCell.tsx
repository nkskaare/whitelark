// One value on a card, the same everywhere (point card, station card): the layer's icon, a swatch in the layer's
// colour for that amount (empty where no colour scale applies), the value, its unit, and a short note at the right.
import type { ReactNode } from 'react';
import type { IconType } from 'react-icons';

export function ValueCell({ icon: Icon, title, color, value, unit, extra, note, className }: {
  icon: IconType;
  title: string;
  /** The swatch's CSS colour; undefined: an empty swatch (a value without colour), null: no swatch at all. */
  color?: string | null;
  value: ReactNode;
  unit?: ReactNode;
  /** After the unit: a wind arrow. */
  extra?: ReactNode;
  /** At the right: a relation (+120 m, in cloud) or an age (3 h ago). */
  note?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`val ${className ?? ''}`} title={title}>
      <Icon size={16} />
      {color !== null && <span className="swatch" style={{ background: color }} />}
      <b>{value}</b>{unit && <span className="u">{unit}</span>}{extra}
      {note && <span className="rel">{note}</span>}
    </div>
  );
}
