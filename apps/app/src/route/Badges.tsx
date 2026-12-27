// The badges of someone who shares routes (docs/PLAN-sharing.md): beside their tag, and all of them on one's own page.
import type { IconType } from 'react-icons';
import {
  TbCalendarHeart,
  TbCheck,
  TbCompass,
  TbDeer,
  TbFeather,
  TbFlame,
  TbHeartFilled,
  TbMapPlus,
  TbShoe,
} from 'react-icons/tb';
import {
  BADGE_RULES,
  HEART_BADGES,
  nextBadge,
  OTHER_BADGES,
  shownBadges,
  type BadgeId,
  type OwnStanding,
} from '@whitelark/core';
import { InfoTip } from '../ui/InfoTip';
import './Badges.css';

const ICONS: Record<BadgeId, IconType> = {
  'first-tracks': TbShoe,
  pathfinder: TbCompass,
  trailblazer: TbFlame,
  'mountain-goat': TbDeer,
  'golden-eagle': TbFeather,
  'new-ground': TbMapPlus,
  'all-year': TbCalendarHeart,
};
const heartsOf = (n: number) => `${n} ${n === 1 ? 'heart' : 'hearts'}`;
/** Each with what it takes. */
const ALL: { id: BadgeId; name: string; takes: string }[] = [
  ...HEART_BADGES.map((b) => ({ ...b, takes: heartsOf(b.hearts) })),
  ...OTHER_BADGES.map((b) => ({
    ...b,
    takes:
      b.id === 'new-ground'
        ? `First in a part of the map, ${heartsOf(BADGE_RULES.newGround)}`
        : `A winter and a summer route, ${heartsOf(BADGE_RULES.allYear)} each`,
  })),
];
export const badgeName = (id: BadgeId) => ALL.find((b) => b.id === id)?.name ?? id;

/** Hearts from others, where there are any. */
export const Hearts = ({ n }: { n?: number }) =>
  n ? (
    <span className="hearts" title={heartsOf(n)}>
      <TbHeartFilled size={12} /> {n}
    </span>
  ) : null;

/** The highest for hearts, and those for something else. */
export function Badges({ badges }: { badges: BadgeId[] }) {
  return shownBadges(badges).map((id) => {
    const { name, takes } = ALL.find((b) => b.id === id)!,
      Icon = ICONS[id];
    return (
      <span key={id} className="person-badge" title={takes}>
        <Icon size={15} /> {name}
      </span>
    );
  });
}

/** Every badge, those still to earn too. */
export function BadgeList({ standing: { badges, counted } }: { standing: OwnStanding }) {
  const next = nextBadge(counted);
  return (
    <section className="badge-list">
      <h4>
        Badges{' '}
        <InfoTip>
          Hearts on your shared routes bring badges. At most {BADGE_RULES.perPerson} hearts from the same person count,
          and your own don’t.
        </InfoTip>
      </h4>
      <ul>
        {ALL.map(({ id, name, takes }) => {
          const Icon = ICONS[id],
            has = badges.includes(id);
          return (
            <li key={id} className={has ? 'has' : ''}>
              <Icon size={18} />
              <span>{name}</span>
              <span className="takes">
                {id === next?.id ? `${counted} of ${takes}` : takes} {has && <TbCheck size={14} title="Yours" />}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
