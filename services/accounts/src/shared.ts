// Routes people share, in the accounts' database (docs/PLAN-sharing.md): the sharer's own side. What everyone sees is in
// everyone.ts, what a moderator does in reports.ts. Every statement for a user names the user.
import { REPORT_LIMITS, type ReportMark, type ReportReason } from '@whitelark/core/src/report';
import {
  routeSquares,
  SHARE_LIMITS,
  type ShareDraft,
  type SharedRoute,
  type SharedWords,
} from '@whitelark/core/src/sharedRoute';
import type { AccountExport } from '@whitelark/core/src/sync';

/** Small letters, so that "the hut.No water" is no address. */
const ADDRESS =
  /:\/\/|\bwww\.|[\p{L}\d-]{2,}\.(?:com|net|org|info|io|app|xyz|shop|site|online|link|co|me|no|se|dk|fi|de|ch|at|fr|it|es|uk|eu|ru)(?![\p{L}\d-])/u;

/** A web or e-mail address in what a route is called or said about it: no adverts. */
export const hasAddress = ({ name, description = '' }: SharedWords) => ADDRESS.test(`${name}\n${description}`);

export interface SharedStore {
  /** The user's own, newest first. */
  of(user: string): Promise<SharedRoute[]>;
  /** 'full' when they have as many as they may. The same route again changes nothing. */
  add(user: string, draft: ShareDraft): Promise<'full' | undefined>;
  /** New words for one of the user's own; the line stays. A new description answers "unsafe" and "wrong". */
  edit(user: string, id: string, words: SharedWords): Promise<void>;
  remove(user: string, id: string): Promise<void>;
  /** The id others know the user by; none before their first shared route. */
  person(user: string): Promise<string | undefined>;
  /** How the user stands: routes hidden or taken down, and whether a moderator stopped them. */
  standing(user: string): Promise<AccountExport['sharing']>;
  /** What the user reported. */
  reported(user: string): Promise<AccountExport['reports']>;
}

type State = { id: string; state: 'hidden' | 'down' | null; why: ReportReason | null; note: string | null };
type Row = State & { origin: string; name: string; meta: string; at: number; points: string };

const metaOf = ({ activity, months, description }: SharedWords) => JSON.stringify({ activity, months, description });

/** What came of the reports on these routes: for the author and the moderators. */
export async function marksOf(db: D1Database, ids: string[]) {
  const { results } = await db
    .prepare(
      `SELECT route, reason FROM reports
       WHERE open = 1 AND counts = 1 AND reason IN ('unsafe', 'wrong') AND route IN (SELECT value FROM json_each(?1))
       GROUP BY route, reason HAVING COUNT(*) >= ?2 ORDER BY reason`,
    )
    .bind(JSON.stringify(ids), REPORT_LIMITS.people)
    .all<{ route: string; reason: ReportMark }>();
  return ({ id, state, why, note }: State): Pick<SharedRoute, 'state' | 'why' | 'note' | 'marks'> => {
    const marks = results.filter((r) => r.route === id).map((r) => r.reason);
    return {
      ...(state && { state }),
      ...(state && why && { why }),
      ...(state && note && { note }),
      ...(marks.length && { marks }),
    };
  };
}

export const d1Shared = (db: D1Database): SharedStore => ({
  async of(user) {
    const { results } = await db
      .prepare(
        `SELECT id, origin, name, meta, at, points, state, why, note FROM shared
         WHERE "user" = ?1 ORDER BY at DESC, id`,
      )
      .bind(user)
      .all<Row>();
    const marks = await marksOf(
      db,
      results.map((r) => r.id),
    );
    return results.map((r) => ({
      id: r.id,
      origin: r.origin,
      name: r.name,
      ...(JSON.parse(r.meta) as Omit<SharedWords, 'name'>),
      shared: new Date(r.at).toISOString(),
      points: JSON.parse(r.points),
      ...marks(r),
    }));
  },

  async add(user, draft) {
    const id = crypto.randomUUID();
    // In one statement, so that two at once can't both be the last one there is room for.
    const route = db
      .prepare(
        `INSERT INTO shared (id, "user", origin, name, meta, at, points)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT COUNT(*) FROM shared WHERE "user" = ?2) < ?8
         ON CONFLICT ("user", origin) DO NOTHING RETURNING id`,
      )
      .bind(
        id,
        user,
        draft.origin,
        draft.name,
        metaOf(draft),
        Date.now(),
        JSON.stringify(draft.points),
        SHARE_LIMITS.routes,
      );
    const squares = db
      .prepare(
        `INSERT INTO shared_squares (x, y, route) SELECT value ->> 0, value ->> 1, ?1 FROM json_each(?2)
         WHERE EXISTS (SELECT 1 FROM shared WHERE id = ?1)`,
      )
      .bind(id, JSON.stringify(routeSquares(draft.points)));
    const [added] = await db.batch([route, squares]);
    if (added!.results.length) {
      await db
        .prepare('UPDATE profiles SET public = ?2 WHERE "user" = ?1 AND public IS NULL')
        .bind(user, crypto.randomUUID())
        .run();
      return;
    }
    const there = await db
      .prepare('SELECT 1 FROM shared WHERE "user" = ?1 AND origin = ?2')
      .bind(user, draft.origin)
      .first();
    return there ? undefined : 'full';
  },

  async edit(user, id, words) {
    await db.batch([
      db
        .prepare(
          `UPDATE reports SET open = 0 WHERE route = ?2 AND reason IN ('unsafe', 'wrong') AND EXISTS (
             SELECT 1 FROM shared WHERE id = ?2 AND "user" = ?1 AND json_extract(meta, '$.description') IS NOT ?3)`,
        )
        .bind(user, id, words.description ?? null),
      db
        .prepare('UPDATE shared SET name = ?3, meta = ?4 WHERE "user" = ?1 AND id = ?2')
        .bind(user, id, words.name, metaOf(words)),
    ]);
  },

  async remove(user, id) {
    await db.prepare('DELETE FROM shared WHERE "user" = ?1 AND id = ?2').bind(user, id).run();
  },

  async person(user) {
    const row = await db
      .prepare('SELECT public FROM profiles WHERE "user" = ?1')
      .bind(user)
      .first<{ public: string | null }>();
    return row?.public ?? undefined;
  },

  async standing(user) {
    const row = await db
      .prepare('SELECT strikes, stopped FROM profiles WHERE "user" = ?1')
      .bind(user)
      .first<{ strikes: number; stopped: number }>();
    return { strikes: row?.strikes ?? 0, stopped: row?.stopped === 1 };
  },

  async reported(user) {
    const { results } = await db
      .prepare(
        `SELECT route, (SELECT public FROM profiles p WHERE p."user" = r.person) AS person, reason, note, at
         FROM reports r WHERE "user" = ?1 ORDER BY at`,
      )
      .bind(user)
      .all<{ route: string | null; person: string; reason: ReportReason; note: string | null; at: number }>();
    return results.map(({ route, person, reason, note, at }) => ({
      ...(route ? { route } : { person }),
      reason,
      ...(note && { note }),
      at: new Date(at).toISOString(),
    }));
  },
});
