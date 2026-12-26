// Settings → Account: the hearts and badges of one's shared routes, and what is new since last time.
import { TbRoute } from 'react-icons/tb';
import { Badges, badgeName, Hearts } from '../route/Badges';
import { useOwn } from '../route/shared';
import { useStandingNews } from '../route/standing';
import { Chip } from '../ui/Button';

/** `onPerson`: opens one's own page. */
export function OwnHearts({ offline, onPerson }: { offline: boolean; onPerson: (id: string) => void }) {
  const own = useOwn(!offline),
    news = useStandingNews(own);
  if (!own) return null;
  return (
    <>
      {news && (news.hearts > 0 || news.badges.length > 0) && (
        <p role="status">
          {news.badges.length > 0 && (
            <b>
              New {news.badges.length === 1 ? 'badge' : 'badges'}: {news.badges.map(badgeName).join(', ')}.{' '}
            </b>
          )}
          {news.hearts > 0 &&
            `Your routes got ${news.hearts} ${news.hearts === 1 ? 'heart' : 'hearts'} since last time.`}
        </p>
      )}
      <div className="account-act">
        <Hearts n={own.standing.hearts} />
        <Badges badges={own.standing.badges} />
        <Chip onClick={() => onPerson(own.person)}>
          <TbRoute /> My shared routes
        </Chip>
      </div>
    </>
  );
}
