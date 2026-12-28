// Photos (an observation's, or those of a route), big, inside the app: the whole screen on a phone, a box over the map on a computer. Several
// photos lie side by side: swipe, the arrow buttons or the arrow keys. Esc, the cross or a click outside closes it.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TbChevronLeft, TbChevronRight, TbX } from 'react-icons/tb';
import type { ObservationDetail } from '@whitelark/core';
import { Button } from './Button';
import './PhotoViewer.css';

export type Photos = NonNullable<ObservationDetail['photos']>;

export function PhotoViewer({
  photos,
  start,
  onClose,
  label = 'Observation photos',
  onShow,
  under,
}: {
  photos: Photos;
  start: number;
  onClose: () => void;
  /** For screen readers. */
  label?: string;
  /** Tells which one is shown, the first too. */
  onShow?: (i: number) => void;
  /** Under photo `i`, in place of its caption. */
  under?: (i: number) => ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [shown, setAt] = useState(start);
  // One may be removed while it is open.
  const at = Math.min(shown, photos.length - 1);
  const [failed, setFailed] = useState<Set<number>>(new Set());
  const go = (i: number, behavior: ScrollBehavior = 'smooth') => {
    const el = strip.current;
    if (el && i >= 0 && i < photos.length) el.scrollTo({ left: i * el.clientWidth, behavior });
  };
  useEffect(() => {
    box.current?.showModal(); // the browser keeps the focus inside, and puts it back after
    go(start, 'instant');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const tell = useRef(onShow);
  tell.current = onShow;
  useEffect(() => tell.current?.(at), [at]);
  // The viewer has the keyboard: nothing reaches the app's hotkeys under it (they listen on the window too, later).
  const onKey = useRef<(k: string) => void>(undefined);
  onKey.current = (k) => {
    if (k === 'Escape') onClose();
    else if (k === 'ArrowLeft') go(at - 1);
    else if (k === 'ArrowRight') go(at + 1);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Typing a caption: the keys are the field's.
      const field = (e.target as HTMLElement).closest?.<HTMLElement>('input, textarea');
      if (field) return e.key === 'Escape' ? field.blur() : undefined; // left, it is saved; then the box closes
      e.stopImmediatePropagation();
      if (/^(Escape|ArrowLeft|ArrowRight)$/.test(e.key)) {
        e.preventDefault();
        onKey.current?.(e.key);
      }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);

  const p = photos[at];
  return (
    <dialog
      ref={box}
      className="photo-viewer"
      aria-label={label}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="photo-box">
        <header>
          <span>{photos.length > 1 ? `Photo ${at + 1} of ${photos.length}` : 'Photo'}</span>
          <Button icon={TbX} label="Close (Esc)" onClick={onClose} />
        </header>
        <div
          className="photo-strip"
          ref={strip}
          onScroll={(e) =>
            setAt(
              Math.max(
                0,
                Math.min(photos.length - 1, Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth)),
              ),
            )
          }
        >
          {photos.map((ph, i) => (
            // Only the one shown and its neighbours are fetched: the photos are large.
            <figure key={i}>
              {failed.has(i) ? (
                <p>The photo could not be loaded. Photos need a network connection.</p>
              ) : (
                Math.abs(i - at) <= 1 && (
                  <img src={ph.large} alt={ph.caption ?? 'Photo'} onError={() => setFailed((f) => new Set(f).add(i))} />
                )
              )}
            </figure>
          ))}
        </div>
        {photos.length > 1 && (
          <>
            <Button
              icon={TbChevronLeft}
              className="prev"
              label="Previous photo (←)"
              disabled={at === 0}
              onClick={() => go(at - 1)}
            />
            <Button
              icon={TbChevronRight}
              className="next"
              label="Next photo (→)"
              disabled={at === photos.length - 1}
              onClick={() => go(at + 1)}
            />
          </>
        )}
        {under && <footer>{under(at)}</footer>}
        {!under && (p?.caption || p?.credit) && (
          <footer>
            {p.caption && <i>{p.caption}</i>}
            {p.credit && <span>© {p.credit}</span>}
          </footer>
        )}
      </div>
    </dialog>
  );
}
