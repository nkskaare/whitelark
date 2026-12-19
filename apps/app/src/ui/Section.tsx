// A section that folds to its heading: in the side panel, and in the cards (the bottom sheet on a phone). Which ones
// are folded is remembered (whitelark.sections).
import { useState, type ReactNode } from 'react';
import { TbChevronDown, TbChevronRight } from 'react-icons/tb';
import { InfoTip } from './InfoTip';
import { useFade } from './useFade';
import './Section.css';

const KEY = 'whitelark.sections';
const read = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return new Set();
  }
};

export function Section({
  id,
  title,
  extra,
  info,
  children,
  defaultClosed,
  className,
}: {
  /** Remembers the folded state under this id. */
  id: string;
  title: ReactNode;
  /** Shown at the right of the heading, also when folded (a count, a size). */
  extra?: ReactNode;
  /** An explanation behind an "i" beside the heading (outside the fold button). */
  info?: ReactNode;
  children: ReactNode;
  defaultClosed?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(() => {
    const closed = read();
    return closed.has(id) ? false : closed.has(`+${id}`) ? true : !defaultClosed;
  });
  const toggle = () => {
    const closed = read();
    closed.delete(id);
    closed.delete(`+${id}`);
    // Store the choice either way, so a section that starts folded remembers being opened.
    closed.add(open ? id : `+${id}`);
    localStorage.setItem(KEY, JSON.stringify([...closed]));
    setOpen(!open);
  };
  // The body unfolds and folds smoothly (its height), and stays while it folds away.
  const fold = useFade(open, 180, false);
  const Chevron = open ? TbChevronDown : TbChevronRight;
  return (
    <section className={`sec ${open ? '' : 'closed'} ${className ?? ''}`}>
      <h2>
        <button className="sec-head" aria-expanded={open} onClick={toggle}>
          <Chevron size={13} className="chev" />
          {title}
          {extra != null && <span className="extra">{extra}</span>}
        </button>
        {info && <InfoTip>{info}</InfoTip>}
      </h2>
      {fold.mounted && (
        <div className={`sec-body ${fold.shown && open ? 'shown' : ''}`} inert={!open}>
          <div>{children}</div>
        </div>
      )}
    </section>
  );
}
