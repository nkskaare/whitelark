// Where a ready-made route comes from, and what its source says about it: on the card of a tapped route, and on a
// saved route that began as one.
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

export function RouteCredits({ credit, meta }: { credit: RouteCredit; meta?: RouteMeta }) {
  // Links come from the source's data: only ordinary web addresses.
  const url = credit.url && /^https:\/\//.test(credit.url) ? credit.url : undefined;
  return (
    <p className="route-credit">
      {meta?.grade && <Grade grade={meta.grade} />}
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
