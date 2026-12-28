// The head of a card in the side panel (point, station, observation, route): what it is (an icon, or a Back button
// in its place when it was opened from another card), its title, and Close, which folds the whole panel away. Sticks to
// the top while the card scrolls. In the phone's sheet it moves up into the line over the pages (ui/SheetPages), beside
// the page's name, so that there is one header, with neither Back nor Close: the sheet is lowered, and the next tap
// picks anew.
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { IconType } from 'react-icons';
import { TbArrowLeft, TbX } from 'react-icons/tb';
import { Button } from './Button';
import './card.css';

/** Where a card's head goes in the phone's sheet; `undefined` outside it, `null` until the sheet has drawn its line. */
export const SheetHead = createContext<HTMLElement | null | undefined>(undefined);

/** Back to the card this one was opened from: "Back to …" and what it does. */
export type CardBack = { label: string; onClick: () => void };

export function CardHead({
  icon: Icon,
  title,
  sub,
  action,
  back,
  onClose,
}: {
  icon: IconType;
  /** A name, coordinates, or a field to rename it: it takes the room left. */
  title: ReactNode;
  /** More about it, small: under the title, or at the top of the card in the sheet. */
  sub?: ReactNode;
  /** A button of the card's own, after the title. Not in the sheet, whose line is short. */
  action?: ReactNode;
  back?: CardBack;
  onClose: () => void;
}) {
  const sheet = useContext(SheetHead);
  if (sheet !== undefined)
    return (
      <>
        {sheet &&
          createPortal(
            <>
              <Icon size={16} />
              <div className="title">{title}</div>
            </>,
            sheet,
          )}
        {sub && <div className="card-sub">{sub}</div>}
      </>
    );
  return (
    <header>
      {back ? <Button small icon={TbArrowLeft} label={back.label} onClick={back.onClick} /> : <Icon size={16} />}
      <div className="title">
        {title}
        {sub && <div className="card-sub">{sub}</div>}
      </div>
      {action}
      <Button small icon={TbX} label="Close (Esc)" onClick={onClose} />
    </header>
  );
}
