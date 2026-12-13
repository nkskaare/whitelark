// A panel that slides in and out from one side: the side panel's body (from the left, next to the rail) and the map
// layers menu (from the right, next to the map buttons).
// - It slides and fades (CSS keyed on `shown`, ui/useFade) and stays, with what it showed, while it goes; meanwhile it
//   takes no input (`inert`).
// - On a phone it is a drawer over the map: a swipe towards its side closes it, and a strip of map beside it (the
//   gutter) closes it on a tap.
// Where it sits and how it slides are the caller's CSS (its `className`); the gutter is `.drawer-gutter`.
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type Ref } from 'react';
import { useFade } from './useFade';
import { useSwipe } from './useSwipe';
import './Drawer.css';

export function Drawer({ open, from, onClose, appear = true, pageClass, className, style, ref, children }: {
  open: boolean;
  /** The side it comes from: a swipe that way closes it, and the gutter is on the other side. */
  from: 'left' | 'right';
  onClose: () => void;
  /** Slide in when it first shows (false: a panel that is already open when the app starts shows at once). */
  appear?: boolean;
  /** While shown, `<pageClass>-open` on the page (`<pageClass>-closing` too while it goes), for the rest of the
   *  screen to make room. Set before the first paint, so it starts from its place off the screen. */
  pageClass?: string;
  className: string;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  const fade = useFade(open, 180, appear);
  const swipe = useSwipe(onClose, 60, from === 'left' ? -1 : 1);
  // What it showed, kept while it goes, so it doesn't empty as it leaves.
  const last = useRef<ReactNode>(children);
  if (open) last.current = children;

  const root = document.documentElement;
  useLayoutEffect(() => {
    if (!pageClass || !fade.mounted) return;
    root.classList.add(`${pageClass}-open`);
    return () => root.classList.remove(`${pageClass}-open`, `${pageClass}-closing`);
  }, [pageClass, fade.mounted, root]);
  // As it goes, the rest is back at once (the drawer keeps its place while it slides out).
  useLayoutEffect(() => {
    if (pageClass && fade.mounted) root.classList.toggle(`${pageClass}-closing`, !open);
  }, [pageClass, fade.mounted, open, root]);

  if (!fade.mounted) return null;
  return (
    <>
      <div ref={ref} className={`panel ${className} ${fade.shown && open ? 'shown' : ''}`} inert={!open} {...swipe.handlers}
        style={swipe.dx ? { ...style, transform: `translateX(${swipe.dx}px)`, transition: 'none' } : style}>
        {open ? children : last.current}
      </div>
      {open && <div className={`drawer-gutter from-${from}`} aria-hidden="true" onClick={onClose} />}
    </>
  );
}
