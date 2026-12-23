// Where a ready-made route comes from, and its source's grade: on the route card, for one just opened and for a saved
// copy.
import { TbExternalLink } from 'react-icons/tb';
import type { RouteCredit, RouteMeta } from '@whitelark/core';
import { InfoTip } from '../ui/InfoTip';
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

export function RouteCredits({ credit }: { credit: RouteCredit }) {
  // Links come from the source's data: only ordinary web addresses.
  const url = credit.url && /^https:\/\//.test(credit.url) ? credit.url : undefined;
  return (
    <p className="route-credit">
      <span className="muted" title={credit.licence}>
        {credit.author ? `${credit.author}, ` : ''}
        {credit.attribution}
      </span>
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer">
          Read more <TbExternalLink size={13} />
        </a>
      )}
    </p>
  );
}
