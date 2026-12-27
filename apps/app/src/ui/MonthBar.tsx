// The twelve months in one row, to pick any of them: tap one, or drag across several. A drag does to all it crosses what
// it did to the first: turns them on, or off.
import { useRef } from 'react';
import './MonthBar.css';

export const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** How far a finger may slip in a tap, in pixels. */
const SLIP = 8;

export function MonthBar({
  value,
  onChange,
  label,
}: {
  /** 1–12. */
  value: number[];
  onChange: (months: number[]) => void;
  /** For screen readers: what the months are for. */
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  /** While pressed: the first, what was picked before (so that dragging back undoes), and whether it became a drag. */
  const press = useRef<{
    from: number;
    /** The month last dragged to. */
    to?: number;
    on: boolean;
    before: number[];
    x: number;
    y: number;
    drag: boolean;
  } | null>(null);

  const under = (x: number) => {
    const r = box.current!.getBoundingClientRect();
    return Math.min(12, Math.max(1, Math.floor(((x - r.left) / r.width) * 12) + 1));
  };
  const paint = (to: number) => {
    const { from, on, before } = press.current!;
    if (to === press.current!.to) return;
    press.current!.to = to;
    const crossed = (m: number) => m >= Math.min(from, to) && m <= Math.max(from, to);
    onChange(MONTHS.map((_, i) => i + 1).filter((m) => (crossed(m) ? on : before.includes(m))));
  };
  return (
    <div
      ref={box}
      className="month-bar"
      role="group"
      aria-label={label}
      onPointerDown={(e) => {
        if (e.button) return;
        const from = under(e.clientX);
        press.current = { from, on: !value.includes(from), before: value, x: e.clientX, y: e.clientY, drag: false };
        box.current!.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p) return;
        if (!p.drag) {
          const x = Math.abs(e.clientX - p.x),
            y = Math.abs(e.clientY - p.y);
          if (Math.max(x, y) < SLIP) return;
          // Up or down: meant to scroll, so nothing is picked.
          if (y > x) press.current = null;
          else p.drag = true;
        }
        if (press.current) paint(under(e.clientX));
      }}
      onPointerUp={() => {
        const p = press.current;
        if (p && !p.drag) paint(p.from);
        press.current = null;
      }}
      onPointerCancel={() => {
        if (press.current) onChange(press.current.before);
        press.current = null;
      }}
    >
      {MONTHS.map((m, i) => (
        <button
          key={m}
          type="button"
          aria-pressed={value.includes(i + 1)}
          // From the keyboard only: a pointer has done it already.
          onClick={(e) => {
            if (e.detail) return;
            onChange(value.includes(i + 1) ? value.filter((x) => x !== i + 1) : [...value, i + 1]);
          }}
        >
          {m}
        </button>
      ))}
    </div>
  );
}
