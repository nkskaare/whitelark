// The hearts someone's shared routes got, and the badges they bring (the rules: packages/core/src/badges.ts). Counted
// each time it is asked for, over the routes others can see.
import { BADGE_RULES, standingOf, type OwnStanding } from '@whitelark/core/src/badges';
import { SHARED_SOURCE } from '@whitelark/core/src/routeLibrary';
import type { SharedWords } from '@whitelark/core/src/sharedRoute';

/** The hearts `h` on a shared route `s`, but for its author's own. */
const GIVEN = `h.kind = 'heart' AND h.deleted = 0 AND h.id = '${SHARED_SOURCE}:' || s.id AND h."user" <> s."user"`;
export const HEARTS = `(SELECT COUNT(*) FROM items h WHERE ${GIVEN})`;

/** `routes`: when they are at hand, all that others can see. */
export async function d1Standing(
  db: D1Database,
  user: string,
  routes?: { meta: string; hearts: number }[],
): Promise<OwnStanding> {
  const rows =
    routes ??
    (
      await db
        .prepare(`SELECT s.meta, ${HEARTS} AS hearts FROM shared s WHERE s."user" = ?1 AND s.state IS NULL`)
        .bind(user)
        .all<{ meta: string; hearts: number }>()
    ).results;
  if (!rows.some((r) => r.hearts)) return standingOf([], 0, false);
  const more = await db
    .prepare(
      `SELECT (
         SELECT SUM(MIN(n, ?2)) FROM (
           SELECT COUNT(*) AS n FROM shared s JOIN items h ON ${GIVEN} WHERE s."user" = ?1 AND s.state IS NULL GROUP BY h."user")
       ) AS counted, EXISTS (
         SELECT 1 FROM shared s WHERE s."user" = ?1 AND s.state IS NULL AND ${HEARTS} >= ?3 AND NOT EXISTS (
           SELECT 1 FROM shared_squares q JOIN shared_squares o ON o.x = q.x AND o.y = q.y JOIN shared e ON e.id = o.route
           WHERE q.route = s.id AND e.state IS NULL AND (e.at, e.id) < (s.at, s.id))
       ) AS new_ground`,
    )
    .bind(user, BADGE_RULES.perPerson, BADGE_RULES.newGround)
    .first<{ counted: number; new_ground: number }>();
  return standingOf(
    rows.map((r) => ({ ...(JSON.parse(r.meta) as SharedWords), hearts: r.hearts })),
    more?.counted ?? 0,
    more?.new_ground === 1,
  );
}
