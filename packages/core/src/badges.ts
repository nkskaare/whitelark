// Badges for people whose shared routes others like (docs/PLAN-sharing.md, "Hearts and badges"). Hearts are the only
// measure. Counted when asked for, never stored: a route that goes takes its hearts along.
import { routeSeason } from './routeLibrary';
import { SEASONS, shareMonth } from './seasons';
import type { SharedWords } from './sharedRoute';

/** For a number of hearts on all of someone's routes; the fewest first. Guesses, to be set again when we see how many people give. */
export const HEART_BADGES = [
  { id: 'first-tracks', name: 'First tracks', hearts: 1 },
  { id: 'pathfinder', name: 'Pathfinder', hearts: 10 },
  { id: 'trailblazer', name: 'Trailblazer', hearts: 50 },
  { id: 'mountain-goat', name: 'Mountain goat', hearts: 200 },
  { id: 'golden-eagle', name: 'Golden eagle', hearts: 1000 },
] as const;
export const BADGE_RULES = {
  /** Hearts from one person that count towards the badges above, so that two friends can't lift each other. */
  perPerson: 3,
  /** Hearts on a route that is the first one in its part of the map. */
  newGround: 5,
  /** Hearts on a winter route, and on another one for summer. */
  allYear: 10,
} as const;
/** For something else than the total. */
export const OTHER_BADGES = [
  { id: 'new-ground', name: 'New ground' },
  { id: 'all-year', name: 'All year round' },
] as const;

export type HeartBadge = (typeof HEART_BADGES)[number];
export type BadgeId = HeartBadge['id'] | (typeof OTHER_BADGES)[number]['id'];
/** `hearts`: all of them, but for the person's own. `badges`: every one they have, in the order of the lists above. */
export type Standing = { hearts: number; badges: BadgeId[] };
/** One's own. `counted`: the hearts that count towards badges. */
export type OwnStanding = Standing & { counted: number };

/** `newGround`: whether one of the routes earned that badge; only the database knows what else is on the map. */
export function standingOf(
  routes: (Pick<SharedWords, 'activity' | 'months'> & { hearts: number })[],
  counted: number,
  newGround: boolean,
): OwnStanding {
  const months = routes
    .filter((r) => r.hearts >= BADGE_RULES.allYear)
    .map(({ activity, months }) => routeSeason({ activities: [activity], ...(months && { months }) })?.months ?? []);
  const allYear = months.some(
    (a, i) => shareMonth(a, SEASONS.winter) && months.some((b, j) => i !== j && shareMonth(b, SEASONS.summer)),
  );
  return {
    hearts: routes.reduce((n, r) => n + r.hearts, 0),
    counted,
    badges: [
      ...HEART_BADGES.filter((b) => counted >= b.hearts).map((b) => b.id),
      ...(newGround ? (['new-ground'] as const) : []),
      ...(allYear ? (['all-year'] as const) : []),
    ],
  };
}

/** The badge for the most hearts, and those for something else: what is shown by a tag. */
export function shownBadges(badges: BadgeId[]): BadgeId[] {
  const top = HEART_BADGES.filter((b) => badges.includes(b.id)).at(-1);
  return [...(top ? [top.id] : []), ...OTHER_BADGES.flatMap((b) => (badges.includes(b.id) ? b.id : []))];
}
export const nextBadge = (counted: number): HeartBadge | undefined => HEART_BADGES.find((b) => counted < b.hearts);

// ---------- What is new since the user last looked ----------

/** What the user has been told. `person`: whose it is, as another account may use the same device. */
export type StandingSeen = { person: string; hearts: number; badges: BadgeId[] };

export const readStandingSeen = (v: unknown): StandingSeen | undefined => {
  const s = v as StandingSeen | null | undefined;
  return typeof s?.person === 'string' && typeof s.hearts === 'number' && Array.isArray(s.badges) ? s : undefined;
};
const ofPerson = (seen: StandingSeen | undefined, person: string) => (seen?.person === person ? seen : undefined);

export function standingNews(now: Standing, person: string, seen?: StandingSeen): Standing {
  const before = ofPerson(seen, person);
  return {
    hearts: Math.max(0, now.hearts - (before?.hearts ?? 0)),
    badges: now.badges.filter((b) => !before?.badges.includes(b)),
  };
}
/** A badge that was lost and comes back is no news. */
export const standingTold = (now: Standing, person: string, seen?: StandingSeen): StandingSeen => ({
  person,
  hearts: now.hearts,
  badges: [...new Set([...(ofPerson(seen, person)?.badges ?? []), ...now.badges])],
});
