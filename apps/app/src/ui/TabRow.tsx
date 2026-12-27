// A row of tabs that scrolls sideways: the views (ui/ViewBar) and the user's routes (route/RouteTabs). Each tab is a Chip
// with the class `tab-item`.
import { Children, useEffect, useRef, useState, type ReactNode } from 'react';
import { TbChevronLeft, TbChevronRight } from 'react-icons/tb';
import { Button } from './Button';
import './TabRow.css';

/** The width of the fade at a side with more tabs (`.more-tabs` in TabRow.css). */
const FADE = 44;

/**
 * The row of tabs: it scrolls sideways, by finger, wheel or the arrow that shows, over a fade, at a side with more.
 */
export function TabRow({
  label,
  picked,
  children,
}: {
  /** What they are, for screen readers and the arrows: "Views". */
  label: string;
  /** The picked tab's id: it is scrolled into sight. */
  picked?: string;
  children: ReactNode;
}) {
  const tabs = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  // The picked tab in sight, also when it was picked before the menu opened.
  useEffect(() => {
    const row = tabs.current,
      on = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !on) return;
    const left = on.offsetLeft - row.offsetLeft;
    // Clear of the fades too (TabRow.css); at the ends of the row there are none, and it can't scroll further.
    if (left < row.scrollLeft + FADE || left + on.offsetWidth > row.scrollLeft + row.clientWidth - FADE)
      row.scrollLeft = left - (row.clientWidth - on.offsetWidth) / 2;
  }, [picked]);

  useEffect(() => {
    const row = tabs.current!;
    const look = () => {
      const left = row.scrollLeft > 1,
        right = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    // An ordinary wheel only goes up and down. React's own onWheel can't keep the menu from scrolling with it.
    const wheel = (e: WheelEvent) => {
      if (row.scrollWidth <= row.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      row.scrollLeft += e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
    };
    look();
    row.addEventListener('scroll', look, { passive: true });
    row.addEventListener('wheel', wheel, { passive: false });
    // The row's own width, and that of its tabs (one added or renamed).
    const size = new ResizeObserver(look);
    size.observe(row);
    for (const tab of row.children) size.observe(tab);
    return () => {
      row.removeEventListener('scroll', look);
      row.removeEventListener('wheel', wheel);
      size.disconnect();
    };
  }, [Children.count(children), picked]);

  const go = (dir: -1 | 1) =>
    tabs.current?.scrollBy({ left: dir * tabs.current.clientWidth * 0.7, behavior: 'smooth' });
  // The arrows are for the mouse: the keyboard and screen readers have the tabs themselves.
  const arrow = (side: 'left' | 'right') => (
    <Button
      icon={side === 'left' ? TbChevronLeft : TbChevronRight}
      label={`More ${label.toLowerCase()} to the ${side}`}
      className={`more-tabs ${side} ${more[side] ? 'shown' : ''}`}
      tabIndex={-1}
      aria-hidden
      onClick={() => go(side === 'left' ? -1 : 1)}
    />
  );
  return (
    <div className="tab-strip">
      <div className="tab-list" ref={tabs} role="group" aria-label={label}>
        {children}
      </div>
      {arrow('left')}
      {arrow('right')}
    </div>
  );
}
