// Where several ready-made routes meet under a tap: a list to pick from. The pick opens in the route card.
import { TbRoute2 } from 'react-icons/tb';
import { SHARED_SOURCE, type LibraryRoute } from '@whitelark/core';
import { CardHead, type CardBack } from '../ui/CardHead';
import { RouteLine } from '../ui/RouteKinds';
import { Hearts } from './Badges';
import { lengthM } from './RouteFacts';
import { km } from './timing';
import './RouteList.css';

export function RouteList({
  routes,
  back,
  onPick,
  onClose,
}: {
  /** The nearest first. */
  routes: LibraryRoute[];
  back?: CardBack;
  onPick: (r: LibraryRoute) => void;
  onClose: () => void;
}) {
  return (
    <div className="card route-list">
      <CardHead icon={TbRoute2} title={<b>{routes.length} routes here</b>} back={back} onClose={onClose} />
      <ul>
        {routes.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => onPick(r)}>
              <RouteLine activity={r.meta.activities[0]} />
              <span>
                {r.name ?? 'Unnamed route'}
                {r.credit.author && r.credit.source === SHARED_SOURCE && (
                  <span className="muted"> {r.credit.author}</span>
                )}
              </span>
              <span className="muted">
                <Hearts n={r.hearts} /> {r.meta.grade?.value}
                {/* Of a part, the length would say nothing. */}
                {!r.partial && ` ${km(r.lines.reduce((s, l) => s + lengthM(l), 0))}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
