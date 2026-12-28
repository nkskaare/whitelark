// The items people sync, in the accounts' database (docs/PLAN-accounts.md, "Sync"). Every statement here names the user:
// that is what keeps one person's items from another.
import {
  isSyncBody,
  itemLimit,
  SYNC_LIMITS,
  type AccountExport,
  type ExportedItem,
  type SyncAnswer,
  type SyncChange,
  type SyncItem,
  type SyncKind,
  type SyncRefusal,
  type SyncRequest,
  type SyncResult,
} from '@whitelark/core/src/sync';

export type Who = { user: string; session: string };

export interface AccountStore {
  /** Takes the changes in, then answers what others changed after `since`. */
  sync(who: Who, req: SyncRequest): Promise<SyncAnswer>;
  /** How many accounts have a heart on this route. Never whose. */
  hearts(route: string): Promise<number>;
  /** Everything kept about this user, but for the tag and avatar (profiles.ts) and shared routes (shared.ts), and photos (photos.ts). */
  everything(user: string): Promise<Omit<AccountExport, 'profile' | 'shared' | 'sharing' | 'reports' | 'photos'>>;
}

type Row = { kind: SyncKind; id: string; rev: number; deleted: number; at: number; body: string | null };
const item = ({ kind, id, rev, deleted, body }: Row): SyncItem =>
  deleted || body === null
    ? { kind, id, rev, deleted: true }
    : { kind, id, rev, deleted: false, body: JSON.parse(body) };
const keyOf = (i: { kind: SyncKind; id: string }) => `${i.kind}/${i.id}`;

/**
 * Writes one change, in one statement, as D1 has no transaction to hold a read and a write together. It gives way
 * (no row back) when the server has a newer version, except:
 * - when the same session wrote that one: the device's version was made from it, and only our answer was lost;
 * - an edit wins over a deletion, so that nobody's work is lost;
 * - of two edits to a view or a setting, the one made last wins. A route gives way, and the device keeps both;
 * - a heart is on or off: what was done last wins, taking it back too.
 */
const WRITE = `
INSERT INTO items ("user", kind, id, rev, deleted, at, session, size, body)
VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(rev), 0) + 1 FROM items WHERE "user" = ?1), ?4, ?5, ?6, ?7, ?8)
ON CONFLICT ("user", kind, id) DO UPDATE SET rev = excluded.rev, deleted = excluded.deleted, at = excluded.at,
  session = excluded.session, size = excluded.size, body = excluded.body
WHERE items.rev = ?9 OR items.session = excluded.session OR (items.deleted = 1 AND excluded.deleted = 0 AND excluded.kind <> 'heart')
  OR (excluded.kind <> 'route' AND (excluded.deleted = 0 OR excluded.kind = 'heart') AND excluded.at > 0 AND excluded.at >= items.at)
RETURNING rev`;

/** Up to 200 items or about SYNC_LIMITS.request characters, whichever comes first; always at least one. */
const READ = `
SELECT kind, id, rev, deleted, at, body FROM items WHERE "user" = ?1 AND rev > ?2 AND rev <= (
  SELECT MAX(rev) FROM (
    SELECT rev, SUM(size) OVER (ORDER BY rev) - size AS before FROM items
    WHERE "user" = ?1 AND rev > ?2 ORDER BY rev LIMIT 200
  ) WHERE before < ?3
) ORDER BY rev`;

export const d1Items = (db: D1Database): AccountStore => ({
  async hearts(route) {
    // One row per account and route (the table's key), so nobody counts twice; nor one's own, on a route one shared.
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM items WHERE kind = 'heart' AND deleted = 0 AND id = ?1
         AND "user" IS NOT (SELECT "user" FROM shared WHERE id = substr(?1, 6) AND ?1 LIKE 'user:%')`,
      )
      .bind(route)
      .first<{ n: number }>();
    return row?.n ?? 0;
  },

  async everything(user) {
    const [who, sessions] = await db.batch<Record<string, string | number>>([
      db.prepare('SELECT email, "createdAt" FROM "user" WHERE id = ?1').bind(user),
      db
        .prepare('SELECT "createdAt", "updatedAt", "expiresAt" FROM session WHERE "userId" = ?1 ORDER BY "createdAt"')
        .bind(user),
    ]);
    const { email, createdAt } = who!.results[0]!;
    const time = (t: string | number) => new Date(t).toISOString();
    const lists: Record<SyncKind, ExportedItem[]> = { route: [], view: [], heart: [], setting: [] };
    const deleted: AccountExport['deleted'] = [];
    // A part at a time, as sync reads them. One that changes meanwhile comes again, newer: the last one counts.
    const rows = new Map<string, Row>();
    for (let since = 0, more = true; more; ) {
      const { results } = await db.prepare(READ).bind(user, since, SYNC_LIMITS.request).all<Row>();
      for (const r of results) rows.set(keyOf(r), r);
      since = results.at(-1)?.rev ?? since;
      more = results.length > 0;
    }
    for (const { kind, id, at, body, deleted: gone } of rows.values()) {
      const changed = at > 0 ? { changed: time(at) } : {};
      if (gone || body === null) deleted.push({ kind, id, ...changed });
      else lists[kind].push({ id, ...changed, value: JSON.parse(body) });
    }
    return {
      app: 'whitelark',
      kind: 'account',
      version: 1,
      made: time(Date.now()),
      email: String(email),
      since: time(createdAt!),
      signedIn: sessions!.results.map((s) => ({
        since: time(s.createdAt!),
        renewed: time(s.updatedAt!),
        until: time(s.expiresAt!),
      })),
      routes: lists.route,
      views: lists.view,
      hearts: lists.heart,
      settings: lists.setting,
      deleted,
    };
  },

  async sync({ user, session }, { since, changes }) {
    const results = changes.length ? await write(changes) : [];
    const [page, top] = await db.batch<Row>([
      db.prepare(READ).bind(user, since, SYNC_LIMITS.request),
      db.prepare('SELECT MAX(rev) AS rev FROM items WHERE "user" = ?1').bind(user),
    ]);
    const rows = page!.results,
      last = top!.results[0]?.rev ?? 0,
      seen = rows.at(-1)?.rev ?? since;
    // Not back to the device what it just sent.
    const own = new Set(results.flatMap((r) => ('rev' in r ? [r.rev] : [])));
    return { user, results, items: rows.filter((r) => !own.has(r.rev)).map(item), seen, more: last > seen };

    async function write(changes: SyncChange[]): Promise<SyncResult[]> {
      const { results: have } = await db
        .prepare('SELECT kind, id, size, deleted FROM items WHERE "user" = ?1')
        .bind(user)
        .all<{ kind: SyncKind; id: string; size: number; deleted: number }>();
      const known = new Map(have.map((h) => [keyOf(h), h]));
      let live = have.filter((h) => !h.deleted).length,
        total = have.reduce((n, h) => n + h.size, 0);
      const refusal = (c: SyncChange, body: string | null): SyncRefusal | undefined => {
        if (body === null) {
          const old = known.get(keyOf(c));
          if (old && !old.deleted) {
            live--;
            total -= old.size;
          }
          return;
        }
        if (!isSyncBody(c.kind, c.id, c.body)) return 'invalid';
        if (body.length > itemLimit(c.kind)) return 'large';
        const old = known.get(keyOf(c)),
          one = old && !old.deleted ? 0 : 1,
          more = body.length - (old?.size ?? 0);
        // What makes it smaller is always welcome. Deleted items leave a small row behind, so those have an end too.
        if (one && (live >= SYNC_LIMITS.items || (!old && known.size >= 5 * SYNC_LIMITS.items))) return 'full';
        if (more > 0 && total + more > SYNC_LIMITS.total) return 'full';
        live += one;
        total += more;
      };
      const now = Date.now(),
        results: SyncResult[] = [],
        writes: { i: number; body: string | null }[] = [];
      changes.forEach((c, i) => {
        const body = c.deleted ? null : JSON.stringify(c.body ?? null),
          refused = refusal(c, body);
        if (refused) results[i] = { refused };
        else if (c.deleted && !known.has(keyOf(c)))
          results[i] = { rev: 0 }; // never came here: nothing to delete
        else writes.push({ i, body });
      });
      if (!writes.length) return results;
      const done = await db.batch<{ rev: number }>(
        writes.map(({ i, body }) => {
          const c = changes[i]!;
          return (
            db
              .prepare(WRITE)
              // A clock that is ahead must not win for ever.
              .bind(user, c.kind, c.id, c.deleted ? 1 : 0, Math.min(c.at, now), session, body?.length ?? 0, body, c.rev)
          );
        }),
      );
      const behind = writes.filter((w, n) => {
        const rev = done[n]!.results[0]?.rev;
        if (rev) results[w.i] = { rev };
        return !rev;
      });
      if (!behind.length) return results;
      const theirs = await db.batch<Row>(
        behind.map(({ i }) =>
          db
            .prepare('SELECT kind, id, rev, deleted, body FROM items WHERE "user" = ?1 AND kind = ?2 AND id = ?3')
            .bind(user, changes[i]!.kind, changes[i]!.id),
        ),
      );
      behind.forEach(({ i, body }, n) => {
        const row = theirs[n]!.results[0]!;
        // The same on both sides: no conflict.
        results[i] = row.body === body ? { rev: row.rev } : { newer: item(row) };
      });
      return results;
    }
  },
});
