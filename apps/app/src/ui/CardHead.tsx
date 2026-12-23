// The head of a card in the side panel (point, station, observation, route): what it is (an icon, or a Back button
// in its place when there is somewhere to go back to), its title, its own buttons, and Close. Sticks to the top while
// the card scrolls. In the phone's sheet it moves up into the line over the pages (ui/SheetPages), beside the page's
// name, so that there is one header; the sheet is lowered instead of closed.
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { IconType } from 'react-icons';
import { TbX } from 'react-icons/tb';
import { Button } from './Button';
import './card.css';

/** Where a card's head goes in the phone's sheet; `undefined` outside it, `null` until the sheet has drawn its line. */
export const SheetHead = createContext<HTMLElement | null | undefined>(undefined);

export function CardHead({
  icon: Icon,
  title,
  sub,
  back,
  actions,
  onClose,
}: {
  icon: IconType;
  /** A name, coordinates, or a field to rename it: it takes the room left. */
  title: ReactNode;
  /** More about it, small: under the title, or at the top of the card in the sheet. */
  sub?: ReactNode;
  /** Back to where the card was opened from: its own icon and words, in place of the card's icon. */
  back?: { icon: IconType; label: string; onClick: () => void };
  /** The card's own buttons, between the title and Close. */
  actions?: ReactNode;
  onClose: () => void;
}) {
  const sheet = useContext(SheetHead);
  const lead = back ? <Button small icon={back.icon} label={back.label} onClick={back.onClick} /> : <Icon size={16} />;
  if (sheet !== undefined)
    return (
      <>
        {sheet &&
          createPortal(
            <>
              {lead}
              <div className="title">{title}</div>
              {actions}
            </>,
            sheet,
          )}
        {sub && <div className="card-sub">{sub}</div>}
      </>
    );
  return (
    <header>
      {lead}
      <div className="title">
        {title}
        {sub && <div className="card-sub">{sub}</div>}
      </div>
      {actions}
      <Button small icon={TbX} label="Close" onClick={onClose} />
    </header>
  );
}
