// The head of a card in the side panel (point, station, observation, route): what it is (an icon, or a Back button
// in its place when there is somewhere to go back to), its title, its own buttons, and Close. Sticks to the top while
// the card scrolls. In the phone's sheet the Close button is hidden (the sheet is lowered instead).
import type { ReactNode } from 'react';
import type { IconType } from 'react-icons';
import { TbX } from 'react-icons/tb';
import { Button } from './Button';
import './card.css';

export function CardHead({
  icon: Icon,
  title,
  back,
  actions,
  onClose,
}: {
  icon: IconType;
  /** A name, coordinates, or a field to rename it: it takes the room left. */
  title: ReactNode;
  /** Back to where the card was opened from: its own icon and words, in place of the card's icon. */
  back?: { icon: IconType; label: string; onClick: () => void };
  /** The card's own buttons, between the title and Close. */
  actions?: ReactNode;
  onClose: () => void;
}) {
  return (
    <header>
      {back ? <Button small icon={back.icon} label={back.label} onClick={back.onClick} /> : <Icon size={16} />}
      <div className="title">{title}</div>
      {actions}
      <Button small icon={TbX} label="Close" onClick={onClose} />
    </header>
  );
}
