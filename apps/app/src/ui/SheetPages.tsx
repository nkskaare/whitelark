// Pages in the phone's bottom sheet (docs/PLAN-sheet-pages.md): one thin line under the time track with the picked
// thing's name (its card's head, ui/CardHead, comes up here), the page's name in grey beside it and a dot per page, and
// the pages side by side under it. Swipe sideways or tap a dot. The swipe is the browser's own sideways scrolling with snap points,
// so it follows the finger and snaps with the phone's own momentum. The page shown is the caller's (`page`), so it
// stays the same between picks when the next pick has it; a page id the pages lack shows the first.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { SheetHead } from './CardHead';
import { tick } from './haptics';
import './SheetPages.css';

export type SheetPage = {
  id: string;
  /** The page's name, shown in grey beside the title while it is in view. */
  word: string;
  /** Its dot's tooltip and name for screen readers. */
  label: string;
  node: ReactNode;
};

export function SheetPages({
  pages,
  page,
  onPage,
}: {
  pages: SheetPage[];
  page: string;
  onPage: (id: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [head, setHead] = useState<HTMLElement | null>(null);
  const at = Math.max(
    0,
    pages.findIndex((p) => p.id === page),
  );
  // The page in view while swiping: the tabs follow the finger, the caller hears of it when the swipe settles.
  const [shown, setShown] = useState(at);
  const smooth = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  // While the row slides to a chosen page, its scroll events are ours: they must not report the pages it passes.
  const jump = useRef<{ left: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const ids = pages.map((p) => p.id).join(',');

  // The row follows the chosen page: a tab (sliding there), a new pick or a sheet just opened (at once).
  useLayoutEffect(() => {
    setShown(at);
    const el = row.current;
    if (!el) return;
    const left = at * el.clientWidth;
    if (Math.abs(el.scrollLeft - left) > 1) {
      clearTimeout(settle.current);
      if (jump.current) clearTimeout(jump.current.timer);
      // If the slide is cut short (or never runs), land there anyway.
      jump.current = {
        left,
        timer: setTimeout(() => {
          jump.current = null;
          el.scrollTo({ left, behavior: 'instant' });
        }, 700),
      };
      el.scrollTo({ left, behavior: smooth.current ? 'smooth' : 'instant' });
    }
    smooth.current = false;
  }, [at, ids]);
  useEffect(
    () => () => {
      clearTimeout(settle.current);
      if (jump.current) clearTimeout(jump.current.timer);
    },
    [],
  );

  const go = (id: string) => {
    smooth.current = true;
    onPage(id);
  };

  return (
    <div className="sheet-pages">
      <div className="sheet-nav">
        <div ref={setHead} className="sheet-head" />
        {pages.length > 1 && (
          <>
            {/* The page's name (UI principle 2: no symbol without its words). */}
            <span className="sheet-name" aria-live="polite">
              {(pages[shown] ?? pages[0]).word}
            </span>
            <div className="sheet-dots" role="tablist" aria-label="Pages">
              {pages.map((p, k) => (
                <Button
                  key={p.id}
                  role="tab"
                  aria-selected={k === shown}
                  label={p.label}
                  className={`page-dot ${k === shown ? 'on' : ''}`}
                  onClick={() => go(p.id)}
                />
              ))}
            </div>
          </>
        )}
      </div>
      <div
        ref={row}
        className="sheet-row"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (jump.current) {
            if (Math.abs(el.scrollLeft - jump.current.left) > 1) return;
            clearTimeout(jump.current.timer);
            jump.current = null;
            return;
          }
          const k = Math.min(pages.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
          setShown(k);
          clearTimeout(settle.current);
          settle.current = setTimeout(() => {
            const id = pages[k]?.id;
            if (id && id !== pages[at]?.id) {
              tick();
              onPage(id);
            }
          }, 120);
        }}
      >
        <SheetHead value={head}>
          {pages.map((p) => (
            <section key={p.id} className="sheet-page" aria-label={p.label}>
              {p.node}
            </section>
          ))}
        </SheetHead>
      </div>
    </div>
  );
}
