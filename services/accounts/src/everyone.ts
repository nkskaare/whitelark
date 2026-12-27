// What everyone sees of shared routes (docs/PLAN-sharing.md), asked by the main Worker for /api/routes/user, which keeps the
// answers a few minutes. Nothing here knows who asks, and nothing hidden or taken down is told, nor an account's own id.
import { thinForMap, type LibraryRoute } from '@whitelark/core/src/routeLibrary';
import {
  SHARED_SOURCE,
  sharedAsLibrary,
  type Person,
  type PersonRoute,
  type SharedWords,
} from '@whitelark/core/src/sharedRoute';
import { avatarOf, type AvatarRow } from './profiles';
import { marksOf } from './shared';

/** The hearts on a shared route `s`, but for its author's own. */
const HEARTS = `(SELECT COUNT(*) FROM items h
  WHERE h.kind = 'heart' AND h.deleted = 0 AND h.id = '${SHARED_SOURCE}:' || s.id AND h."user" <> s."user")`;
/** In one map square, of each activity: those with the most hearts. */
const IN_SQUARE = 20;

export interface EveryoneStore {
  /** Thinned, and without their descriptions: opening one asks for it whole. */
  inSquare(x: number, y: number): Promise<LibraryRoute[]>;
  route(id: string): Promise<LibraryRoute | undefined>;
  /** Someone with routes others can see; the most hearts first. */
  person(id: string): Promise<Person | undefined>;
}

type Row = { id: string; name: string; meta: string; at: number; points: string; public: string; tag: string | null };

const COLUMNS = `s.id, s.name, s.meta, s.at, s.points, p.public, CASE WHEN p.state IS NULL THEN p.tag END AS tag`;

export const d1Everyone = (db: D1Database): EveryoneStore => {
  const library = async (rows: (Row & { hearts: number })[]): Promise<LibraryRoute[]> => {
    const marks = await marksOf(
      db,
      rows.map((r) => r.id),
    );
    return rows.map((r) => ({
      ...sharedAsLibrary(
        {
          id: r.id,
          name: r.name,
          ...(JSON.parse(r.meta) as Omit<SharedWords, 'name'>),
          shared: new Date(r.at).toISOString(),
          points: JSON.parse(r.points),
          ...marks({ id: r.id, state: null, why: null, note: null }),
        },
        { id: r.public, ...(r.tag && { tag: r.tag }) },
      ),
      hearts: r.hearts,
    }));
  };
  return {
    async inSquare(x, y) {
      // Which ones first: the lines are long, and only those that are answered are read.
      const { results } = await db
        .prepare(
          `WITH best AS (
             SELECT id, hearts, row_number() OVER (PARTITION BY activity ORDER BY hearts DESC, at DESC, id) AS place FROM (
               SELECT s.id, s.at, s.meta ->> 'activity' AS activity, ${HEARTS} AS hearts
               FROM shared_squares q JOIN shared s ON s.id = q.route WHERE q.x = ?1 AND q.y = ?2 AND s.state IS NULL
             )
           )
           SELECT ${COLUMNS}, best.hearts FROM best JOIN shared s ON s.id = best.id JOIN profiles p ON p."user" = s."user"
           WHERE best.place <= ?3 ORDER BY best.hearts DESC, s.at DESC, s.id`,
        )
        .bind(x, y, IN_SQUARE)
        .all<Row & { hearts: number }>();
      return (await library(results)).map((r) => thinForMap({ ...r, meta: { ...r.meta, description: undefined } }));
    },

    async route(id) {
      const row = await db
        .prepare(
          `SELECT ${COLUMNS}, ${HEARTS} AS hearts FROM shared s JOIN profiles p ON p."user" = s."user"
           WHERE s.id = ?1 AND s.state IS NULL`,
        )
        .bind(id)
        .first<Row & { hearts: number }>();
      return row ? (await library([row]))[0] : undefined;
    },

    async person(id) {
      const row = await db
        .prepare('SELECT "user", tag, symbol, colour, picture, state FROM profiles WHERE public = ?1')
        .bind(id)
        .first<AvatarRow & { user: string; tag: string | null; state: string | null }>();
      if (!row) return;
      const { results } = await db
        .prepare(
          `SELECT s.id, s.name, s.meta, s.at, s.points ->> '$[0]' AS start, ${HEARTS} AS hearts FROM shared s
           WHERE s."user" = ?1 AND s.state IS NULL ORDER BY hearts DESC, s.at DESC, s.id`,
        )
        .bind(row.user)
        .all<{ id: string; name: string; meta: string; at: number; start: string; hearts: number }>();
      if (!results.length) return;
      return {
        id,
        ...(!row.state && { ...(row.tag && { tag: row.tag }), ...avatarOf(row) }),
        hearts: results.reduce((n, r) => n + r.hearts, 0),
        routes: results.map((r): PersonRoute => {
          const { activity, months } = JSON.parse(r.meta) as SharedWords;
          return {
            id: r.id,
            name: r.name,
            activity,
            ...(months && { months }),
            shared: new Date(r.at).toISOString(),
            hearts: r.hearts,
            at: JSON.parse(r.start),
          };
        }),
      };
    },
  };
};
