// The footer along the bottom. Two sizes:
// - min: one thin line: play, the time, the track, and the legend's colours on the right.
// - max: the time track across the whole width, the time and its controls under it, then the graphs for the picked
//   point or route across the whole width, and at the foot the graphs' key (left) and the map legend (right).
// One button at the right end switches between them. It is also a bottom sheet: drag its handle (on a phone) or its
// background up or down, it follows the finger, and snaps to the other size when let go. Switching slides: the
// footer's height, and the track widens or narrows to its new place. On a phone with nothing picked (`onlySmall`), the
// big size has nothing to show: a drag still follows the finger, and the sheet springs back to the small size.
import { Button } from './Button';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { TbChevronDown, TbChevronUp } from 'react-icons/tb';
import './Footer.css';

export type FooterMode = 'min' | 'max';

/** A size from before there were two (normal, open): both are the big one now. */
export const footerMode = (s: string | null | undefined): FooterMode => (s === 'min' ? 'min' : 'max');

/** A drag shorter than this (px) is a tap; longer, the sheet follows the finger. */
const SLOP = 6;
/** A drag this far (px) switches the size on release. */
const SNAP = 36;
/** How long the switch slides (ms). */
const SLIDE = 220;

type Snap = { h: number; top?: number; track?: DOMRect };

export function Footer({
  mode,
  onMode,
  slider,
  legend,
  drawer,
  card,
  onlySmall,
}: {
  mode: FooterMode;
  onMode: (m: FooterMode) => void;
  /** The time slider, given whether it should be one line. */
  slider: (compact: boolean) => ReactNode;
  legend: ReactNode;
  /** The graphs, when a point or route is picked: [chart, side column (its key)]. */
  drawer?: ReactNode;
  /**
   * Phone only: the picked thing's pages (point, station, observation, route; ui/SheetPages), under the time track, in
   * the big sheet only (the small one is the track and one row: play, the time, the legend). The big sheet reads from
   * the top: time track, pages, and the legend on one line at its foot. Its graphs are one of the pages, so there is
   * no drawer then.
   */
  card?: () => ReactNode;
  /** Phone, nothing picked: the big size has nothing to show, so the sheet always settles small. */
  onlySmall?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; h: number; moved: boolean; handle: boolean } | null>(null);
  // While dragging: the sheet's height under the finger, and which content it shows (growing reveals the big size's
  // content, clipped). After release: the height it was let go at, to slide from there to its new height.
  const [live, setLive] = useState<{ h: number; mode: FooterMode } | null>(null);
  const [settleFrom, setSettleFrom] = useState<Snap | null>(null);

  const content: FooterMode = live?.mode ?? mode;
  // The size switched (a button, a key, a pick): note where things were, from the page as it still is, so the switch
  // can slide from there. Read during render on purpose: the page still shows the old size.
  const was = useRef<FooterMode>(content);
  const pending = useRef<Snap | null>(null);
  if (content !== was.current) {
    was.current = content;
    const el = ref.current;
    if (el && !live && !drag.current && settleFrom === null) {
      const r = el.getBoundingClientRect();
      const snap: Snap = { h: r.height, top: r.top, track: el.querySelector('.track')?.getBoundingClientRect() };
      // Not a state change in render: kept for the layout effect below.
      pending.current = snap;
    }
  }

  useLayoutEffect(() => {
    const el = ref.current;
    const from = settleFrom ?? pending.current;
    if (!from || !el) return;
    pending.current = null;
    if (settleFrom) setSettleFrom(null);
    // Held at the old height, clipped, while the new content settles (the graphs draw once they know their width, a
    // frame or two later); then it slides to the new height.
    el.style.overflow = 'hidden';
    el.style.transition = 'none';
    el.style.height = `${from.h}px`;
    // The track: from its old place in the footer and its old width to the new ones (its marks are placed in %, so
    // they spread as it widens). Up and down it rides with the footer's top edge.
    const track = el.querySelector<HTMLElement>('.track');
    const box = el.getBoundingClientRect(),
      now = track?.getBoundingClientRect();
    const moved = !!(
      track &&
      now &&
      from.track &&
      from.top != null &&
      (Math.abs(now.width - from.track.width) > 1 || Math.abs(now.left - from.track.left) > 1)
    );
    if (moved) {
      track!.style.transition = 'none';
      track!.style.width = `${from.track!.width}px`;
      track!.style.flex = 'none';
      track!.style.transform = `translate(${from.track!.left - now!.left}px, ${from.track!.top - from.top! - (now!.top - box.top)}px)`;
    }
    let frame = requestAnimationFrame(
      () =>
        (frame = requestAnimationFrame(() => {
          el.style.height = '';
          const to = el.getBoundingClientRect().height;
          el.style.height = `${from.h}px`;
          el.getBoundingClientRect(); // start from there
          const ease = `${SLIDE}ms cubic-bezier(.2, .7, .2, 1)`;
          el.style.transition = `height ${ease}`;
          el.style.height = `${to}px`;
          if (moved) {
            track!.style.transition = `width ${ease}, transform ${ease}`;
            track!.style.width = `${now!.width}px`;
            track!.style.transform = 'none';
          }
          setTimeout(done, SLIDE + 40);
        })),
    );
    const done = () => {
      el.style.height = '';
      el.style.overflow = '';
      el.style.transition = '';
      if (track) {
        track.style.transition = '';
        track.style.width = '';
        track.style.flex = '';
        track.style.transform = '';
      }
    };
    // Not cancelled when settleFrom clears (that re-runs this effect, and the slide must still finish).
    void frame;
  }, [settleFrom, content]);

  // How much of the window's foot the footer takes, and a gap above it: `--footer-space` on the page. On a phone the
  // drawers (the side panel, the layers menu) end there, just above the sheet, whatever its size.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement.style;
    const fit = () =>
      root.setProperty('--footer-space', `${Math.round(window.innerHeight - el.getBoundingClientRect().top + 8)}px`);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
      root.removeProperty('--footer-space');
    };
  }, []);

  const other: FooterMode = content === 'min' ? 'max' : 'min';
  return (
    <footer
      ref={ref}
      className={`panel footer ${content} ${drawer ? 'with-graphs' : ''} ${live ? 'dragging' : ''}`}
      style={live ? { height: live.h, overflow: 'hidden' } : undefined}
      // Drag on the handle or the footer's own background (not on the track, a button or the graphs).
      onPointerDown={(e) => {
        const t = e.target as HTMLElement;
        if (
          !t.closest('.sheet-handle') &&
          t.closest('button, .track, input, select, svg.chart, .drawer-chart, .drawer-side, .footer-card')
        )
          return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
          y: e.clientY,
          h: e.currentTarget.getBoundingClientRect().height,
          moved: false,
          handle: !!t.closest('.sheet-handle'),
        };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.abs(dy) < SLOP) return;
        d.moved = true;
        const h = Math.min(window.innerHeight * 0.85, Math.max(32, d.h - dy));
        setLive({ h, mode: dy < 0 ? 'max' : mode });
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        const dy = e.clientY - d.y;
        if (!d.moved) {
          // A tap on the handle switches the size. Where the press began, not the release's target: the pointer is
          // captured by the footer, so the release lands on the footer itself.
          if (d.handle) onMode(onlySmall ? 'min' : other);
          return;
        }
        const from = live?.h ?? d.h;
        setLive(null);
        const next: FooterMode = onlySmall ? 'min' : Math.abs(dy) < SNAP ? mode : dy < 0 ? 'max' : 'min';
        if (next !== mode) onMode(next);
        setSettleFrom({ h: from });
      }}
      onPointerCancel={() => {
        drag.current = null;
        setLive(null);
      }}
    >
      <div className="sheet-handle" title="Drag up or down, or tap, to size the footer" aria-hidden="true">
        <i />
      </div>
      <div className="footer-time">{slider(content === 'min')}</div>
      {card && content === 'max' && <div className="footer-card">{card()}</div>}
      {content === 'max' && drawer}
      <div className="footer-legend">{legend}</div>
      <div className="footer-tools">
        {/* On a phone hidden: the sheet's handle sizes the footer, and the time row gets the full width. */}
        {content === 'min' ? (
          <Button
            small
            icon={TbChevronUp}
            className="fold"
            label={drawer ? 'Bigger, with the graphs (F)' : 'Bigger (F)'}
            onClick={() => onMode('max')}
          />
        ) : (
          <Button small icon={TbChevronDown} className="fold" label="Smaller (F)" onClick={() => onMode('min')} />
        )}
      </div>
    </footer>
  );
}
