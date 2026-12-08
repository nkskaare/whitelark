// A side panel section that folds to its heading. Which ones are folded is remembered (snowy.sections).
import { useState, type ReactNode } from 'react';
import { TbChevronDown, TbChevronRight } from 'react-icons/tb';

const KEY = 'snowy.sections';
const read = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return new Set();
  }
};

export function Section({ id, title, extra, children, defaultClosed }: {
  /** Remembers the folded state under this id. */
  id: string;
  title: ReactNode;
  /** Shown at the right of the heading, also when folded (a count, a size). */
  extra?: ReactNode;
  children: ReactNode;
  defaultClosed?: boolean;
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
  const Chevron = open ? TbChevronDown : TbChevronRight;
  return (
    <section className={open ? 'sec' : 'sec closed'}>
      <h2>
        <button className="sec-head" aria-expanded={open} onClick={toggle}>
          <Chevron size={13} className="chev" />{title}
          {extra != null && <span className="extra">{extra}</span>}
        </button>
      </h2>
      {open && children}
    </section>
  );
}
