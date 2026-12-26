// Routes people share, in the accounts' database (docs/PLAN-sharing.md): the sharer's own side. Every statement for a user names the user.
import {
  routeSquares,
  SHARE_LIMITS,
  type ShareDraft,
  type SharedRoute,
  type SharedWords,
} from '@whitelark/core/src/sharedRoute';

export interface SharedStore {
  /** The user's own, newest first. */
  of(user: string): Promise<SharedRoute[]>;
  /** 'full' when they have as many as they may. The same route again changes nothing. */
  add(user: string, draft: ShareDraft): Promise<'full' | undefined>;
  /** New words for one of the user's own; the line stays. */
  edit(user: string, id: string, words: SharedWords): Promise<void>;
  remove(user: string, id: string): Promise<void>;
}

type Row = { id: string; origin: string; name: string; meta: string; at: number; points: string };

const metaOf = ({ activity, months, description }: SharedWords) => JSON.stringify({ activity, months, description });

export const d1Shared = (db: D1Database): SharedStore => ({
  async of(user) {
    const { results } = await db
      .prepare('SELECT id, origin, name, meta, at, points FROM shared WHERE "user" = ?1 ORDER BY at DESC, id')
      .bind(user)
      .all<Row>();
    return results.map((r) => ({
      id: r.id,
      origin: r.origin,
      name: r.name,
      ...(JSON.parse(r.meta) as Omit<SharedWords, 'name'>),
      shared: new Date(r.at).toISOString(),
      points: JSON.parse(r.points),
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
    if (added!.results.length) return;
    const there = await db
      .prepare('SELECT 1 FROM shared WHERE "user" = ?1 AND origin = ?2')
      .bind(user, draft.origin)
      .first();
    return there ? undefined : 'full';
  },

  async edit(user, id, words) {
    await db
      .prepare('UPDATE shared SET name = ?3, meta = ?4 WHERE "user" = ?1 AND id = ?2')
      .bind(user, id, words.name, metaOf(words))
      .run();
  },

  async remove(user, id) {
    await db.prepare('DELETE FROM shared WHERE "user" = ?1 AND id = ?2').bind(user, id).run();
  },
});
