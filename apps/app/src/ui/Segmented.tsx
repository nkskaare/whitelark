// A segmented control for choices that exclude each other (one weather layer at a time, one of its options): the
// buttons joined in one frame, and a filled highlight that slides to the one picked. Press and slide the finger (or the
// mouse) along it: the highlight follows, and letting go picks the one under it. Tapping the picked one again turns
// it off where none is allowed (`allowNone`). Horizontal (filling the width), or vertical for the rail. Built on
// ButtonGroup and Button, so it lines up with single buttons and follows the theme.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button, ButtonGroup } from './Button';
import './Segmented.css';

export type SegItem<T extends string> = {
  id: T;
  /** What the button shows: an icon, or an icon and a short word. */
  content: ReactNode;
  title: string;
  /** Shown but not quite available (faded); still clickable, the caller decides what a pick does. */
  na?: boolean;
};

export function Segmented<T extends string>({
  items,
  value,
  onPick,
  allowNone,
  vertical,
  label,
  className = '',
}: {
  items: SegItem<T>[];
  value: T | null | undefined;
  onPick: (id: T | null) => void;
  allowNone?: boolean;
  vertical?: boolean;
  /** For screen readers: what is being chosen. */
  label: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const btns = useRef(new Map<T, HTMLButtonElement>());
  // While pressed and sliding: the item under the pointer (the highlight goes there).
  const [hover, setHover] = useState<T | null>(null);
  const press = useRef<{ id: T; x: number; y: number; slid: boolean } | null>(null);
  // The last press was a slide: its click (which follows the release) must not also pick.
  const slid = useRef(false);
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [animate, setAnimate] = useState(false);
  const shown = hover ?? value ?? null;

  // The highlight's place: the shown button's box, relative to the group.
  useLayoutEffect(() => {
    const measure = () => {
      const b = shown ? btns.current.get(shown) : undefined;
      setRect(b ? { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [shown, items.length]);
  // No slide on the first paint, only on changes.
  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const under = (x: number, y: number): T | null => {
    for (const [id, b] of btns.current) {
      const r = b.getBoundingClientRect();
      if (vertical ? y >= r.top && y < r.bottom : x >= r.left && x < r.right) return id;
    }
    return null;
  };
  const pick = (id: T) => onPick(id === value && allowNone ? null : id);

  return (
    <ButtonGroup
      ref={box}
      vertical={vertical}
      className={`segmented ${vertical ? '' : 'fill'} ${className}`}
      role="radiogroup"
      label={label}
      onPointerDown={(e) => {
        const id = under(e.clientX, e.clientY);
        slid.current = false;
        if (id === null) return;
        press.current = { id, x: e.clientX, y: e.clientY, slid: false };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p) return;
        const d = vertical ? e.clientY - p.y : e.clientX - p.x;
        if (!p.slid && Math.abs(d) < 8) return;
        if (!p.slid) {
          p.slid = true;
          box.current!.setPointerCapture(e.pointerId);
        }
        const id = under(e.clientX, e.clientY);
        if (id !== null) setHover(id);
      }}
      onPointerUp={(e) => {
        const p = press.current;
        press.current = null;
        if (!p?.slid) return; // a tap: the button's click handles it
        slid.current = true;
        const id = under(e.clientX, e.clientY) ?? hover;
        setHover(null);
        if (id !== null && id !== value) onPick(id);
      }}
      onPointerCancel={() => {
        press.current = null;
        setHover(null);
      }}
      onClickCapture={(e) => {
        if (slid.current) {
          e.stopPropagation();
          slid.current = false;
        }
      }}
    >
      {rect && (
        <span
          className="seg-thumb"
          aria-hidden="true"
          style={{
            transform: `translate(${rect.x}px, ${rect.y}px)`,
            width: rect.w,
            height: rect.h,
            transition: animate ? undefined : 'none',
          }}
        />
      )}
      {items.map((it) => (
        <Button
          key={it.id}
          ref={(b) => {
            if (b) btns.current.set(it.id, b);
            else btns.current.delete(it.id);
          }}
          role="radio"
          aria-checked={value === it.id}
          label={it.title}
          on={shown === it.id}
          className={it.na ? 'na' : ''}
          onClick={() => pick(it.id)}
        >
          {it.content}
        </Button>
      ))}
    </ButtonGroup>
  );
}
