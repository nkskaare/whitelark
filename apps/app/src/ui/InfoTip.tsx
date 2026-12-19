// The "i" helper: longer explanations and disclaimers stay out of the way until asked for. Hover shows the text (with a
// mouse), a click or tap keeps it open; Esc, a click elsewhere or another click closes it. Readable outdoors first:
// what is on screen is what matters, the background sits one tap away.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { TbInfoCircle } from 'react-icons/tb';
import { useFade } from './useFade';
import './InfoTip.css';

const WIDTH = 280;

export function InfoTip({
  children,
  label = 'More about this',
  size = 14,
}: {
  children: ReactNode;
  label?: string;
  size?: number;
}) {
  const [pinned, setPinned] = useState(false);
  const [hover, setHover] = useState(false);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number }>();
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const open = pinned || hover;
  const fade = useFade(open, 120);

  // Below the icon, or above it near the bottom of the screen; kept inside the screen sideways.
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left + r.width / 2 - WIDTH / 2, window.innerWidth - WIDTH - 8));
    setPos(
      r.bottom > window.innerHeight * 0.6
        ? { left, bottom: window.innerHeight - r.top + 6 }
        : { left, top: r.bottom + 6 },
    );
  }, [open]);

  useEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => {
      if (!btn.current?.contains(e.target as Node) && !pop.current?.contains(e.target as Node)) setPinned(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPinned(false);
      }
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', esc, true);
    };
  }, [pinned]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`info-tip ${open ? 'on' : ''}`}
        aria-label={label}
        title={open ? undefined : label}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setPinned((x) => !x);
          setHover(false);
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') setHover(true);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') setHover(false);
        }}
      >
        <TbInfoCircle size={size} />
      </button>
      {fade.mounted &&
        pos &&
        createPortal(
          <div
            ref={pop}
            className={`info-pop ${fade.shown && open ? 'shown' : ''}`}
            role="tooltip"
            style={{ ...pos, width: WIDTH }}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
