// Everything one person shares (docs/PLAN-sharing.md), opened from their tag on a route's card.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TbFlag, TbUser } from 'react-icons/tb';
import type { OwnStanding, Person, PersonRoute } from '@whitelark/core';
import { Avatar } from '../account/Avatar';
import { NotShared, personQuery } from '../data/routes';
import { Button } from '../ui/Button';
import { CardHead, type CardBack } from '../ui/CardHead';
import { RouteLine } from '../ui/RouteKinds';
import { BadgeList, Badges, Hearts } from './Badges';
import { ReportForm } from './ReportForm';
import './RouteList.css';
import './PersonCard.css';

export function PersonCard({
  id,
  own,
  back,
  onPick,
  onClose,
}: {
  /** The id others know them by. */
  id: string;
  /** The user's own page: how they stand now. */
  own?: OwnStanding;
  back?: CardBack;
  onPick: (r: PersonRoute, by: Person) => void;
  onClose: () => void;
}) {
  const { data: person, error } = useQuery(personQuery(id));
  const [reporting, setReporting] = useState(false);
  return (
    <div className="card route-list person-card">
      <CardHead
        icon={TbUser}
        title={<b>{person ? (person.tag ? `@${person.tag}` : 'No tag') : 'Shared routes'}</b>}
        back={back}
        onClose={onClose}
      />
      {error && (
        <p className="hint" role="status">
          {error instanceof NotShared ? 'No shared routes any more.' : 'Could not be loaded. Try again in a moment.'}
        </p>
      )}
      {!person && !error && <p className="hint">Loading…</p>}
      {person && (
        <>
          <div className="person">
            <Avatar avatar={person.avatar} />
            <div>
              <span>
                {person.routes.length} {person.routes.length === 1 ? 'route' : 'routes'}
              </span>
              <Hearts n={(own ?? person).hearts} />
              <Badges badges={(own ?? person).badges} />
            </div>
            {!own && (
              <Button
                small
                icon={TbFlag}
                on={reporting}
                label="Report or hide this person"
                onClick={() => setReporting(!reporting)}
              />
            )}
          </div>
          {reporting && (
            <ReportForm person={{ id, tag: person.tag }} onClose={() => setReporting(false)} onHidden={onClose} />
          )}
          {own && <BadgeList standing={own} />}
          <ul>
            {person.routes.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => onPick(r, person)}>
                  <RouteLine activity={r.activity} />
                  <span>{r.name}</span>
                  <Hearts n={r.hearts} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
