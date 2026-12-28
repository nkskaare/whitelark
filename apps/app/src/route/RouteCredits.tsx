// Where a ready-made route comes from, and its source's grade: on the route card, for one just opened and for a saved
// copy.
import { useQuery } from '@tanstack/react-query';
import { TbExternalLink, TbRosetteDiscountCheck } from 'react-icons/tb';
import { isOfficial, type LibraryRoute, type RouteCredit, type RouteMeta } from '@whitelark/core';
import { Avatar } from '../account/Avatar';
import { personQuery } from '../data/routes';
import { Chip } from '../ui/Button';
import { InfoTip } from '../ui/InfoTip';
import { Badges, Hearts } from './Badges';
import './PersonCard.css';
import './RouteCredits.css';

/** The source's grade, with its scale explained. */
export function Grade({ grade }: { grade: NonNullable<RouteMeta['grade']> }) {
  return (
    <span className="route-grade">
      <b>{grade.value}</b> {grade.scale}{' '}
      {grade.about && (
        <InfoTip label="What the grade means">
          <p>{grade.about}</p>
        </InfoTip>
      )}
    </span>
  );
}

/** How much a route counts, small: official, or the hearts a person's got. */
export function Standing({ route }: { route: Pick<LibraryRoute, 'credit' | 'hearts'> }) {
  return isOfficial(route.credit) ? (
    <span className="official" title="Official: from a mapping agency, a club or an authority">
      <TbRosetteDiscountCheck size={14} aria-label="Official" />
    </span>
  ) : (
    <Hearts n={route.hearts} />
  );
}

/** Whom the route is from: an official source, or the person who shared it, whose tag opens all they share. */
export function RouteCredits({ credit, onPerson }: { credit: RouteCredit; onPerson?: (id: string) => void }) {
  const { authorId: id, author, attribution, shared, licence } = credit;
  // Asked for the avatar, and the tag as it is now. Without a network: the tag as it was.
  const { data: person } = useQuery(personQuery(onPerson && id));
  if (isOfficial(credit)) {
    // Links come from the source's data: only ordinary web addresses.
    const url = credit.url && /^https:\/\//.test(credit.url) ? credit.url : undefined;
    return (
      <p className="route-credit">
        <Standing route={{ credit }} />
        <span className="muted" title={licence}>
          Official · {author ? `${author}, ` : ''}
          {attribution}
        </span>
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer">
            Read more <TbExternalLink size={13} />
          </a>
        )}
      </p>
    );
  }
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
