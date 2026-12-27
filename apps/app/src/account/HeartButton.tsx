// The heart on a ready-made route's card (and on the user's copy of one), with how many it has from everyone. Not there
// where the server has no accounts.
import { TbHeart, TbHeartFilled } from 'react-icons/tb';
import { libraryId, type LatLon, type Route } from '@whitelark/core';
import { Button } from '../ui/Button';
import { toggleHeart, useHeart } from './hearts';
import './HeartButton.css';

export function HeartButton(p: {
  route: Route;
  /** On the route, for the list to move the map to. */
  at?: LatLon;
  /** The number may be asked for: online, and no offline pack open. */
  online: boolean;
  /** The user shared it: no heart to give, only the number. */
  own?: boolean;
  /** A heart needs an account. */
  onSignIn: () => void;
}) {
  const { from, meta, name } = p.route,
    id = libraryId(from),
    heart = useHeart(id, p.online);
  if (!id || !from || !heart) return null;
  const { on, total, signedIn } = heart;
  if (p.own)
    return total ? (
      <Button
        small
        className="heart"
        icon={TbHeart}
        label={`${total} ${total === 1 ? 'heart' : 'hearts'} so far`}
        disabled
      >
        <span>{total}</span>
      </Button>
    ) : null;
  const act = !signedIn
    ? 'I like this route: sign in first'
    : on
      ? 'Take your heart back'
      : 'I like this route (that doesn’t mean it is safe)';
  const given = total ? `. ${total} ${total === 1 ? 'heart' : 'hearts'} so far` : '';
  return (
    <Button
      small
      className="heart"
      icon={on ? TbHeartFilled : TbHeart}
      on={signedIn ? on : undefined}
      label={act + given}
      onClick={() =>
        signedIn
          ? toggleHeart({
              id,
              name,
              ...(p.at && { at: { lat: p.at.lat, lon: p.at.lon } }),
              meta: { activities: meta?.activities ?? ['other'], ...(meta?.grade && { grade: meta.grade }) },
              credit: from,
            })
          : p.onSignIn()
      }
    >
      {!!total && <span>{total}</span>}
    </Button>
  );
}
