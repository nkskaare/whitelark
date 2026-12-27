// Who shared a route and when, on its card: the tag opens everything they share.
import { useQuery } from '@tanstack/react-query';
import type { RouteCredit } from '@whitelark/core';
import { Avatar } from '../account/Avatar';
import { personQuery } from '../data/routes';
import { Chip } from '../ui/Button';
import { Badges } from './Badges';
import './PersonCard.css';

export function SharedBy({ credit, onPerson }: { credit: RouteCredit; onPerson?: (id: string) => void }) {
  const { authorId: id, author, shared, licence } = credit;
  // Asked for the avatar, and the tag as it is now. Without a network: the tag as it was.
  const { data: person } = useQuery(personQuery(onPerson && id));
  const tag = person ? (person.tag ? `@${person.tag}` : undefined) : author;
  return (
    <div className="shared-by">
      <Chip disabled={!id || !onPerson} title="Everything they share" onClick={() => id && onPerson?.(id)}>
        <Avatar avatar={person?.avatar} /> {tag ?? 'No tag'}
      </Chip>
      {person && <Badges badges={person.badges} />}
      <span className="muted">
        {shared &&
          `Shared ${new Date(shared).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} · `}
        {licence}
      </span>
    </div>
  );
}
