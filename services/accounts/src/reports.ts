// Reports on shared routes and those who share them, and the moderators' list (docs/PLAN-sharing.md), in the accounts' database. What a report does
// is in packages/core/src/report.ts.
import {
  REPORT_LIMITS,
  REPORT_REASONS,
  type ModeratedRoute,
  type Moderation,
  type ModeratorAct,
  type OpenReport,
  type Report,
  type ReportReason,
} from '@whitelark/core/src/report';
import type { SharedWords } from '@whitelark/core/src/sharedRoute';
import { avatarOf, type AvatarRow } from './profiles';
import { marksOf } from './shared';

/** Reports without an account that are kept for one route or person: more add nothing, and anyone can send them. */
const NAMELESS = 20;
/** Routes on the list at once: with their lines, about a megabyte. */
const LISTED = 50;

export interface ReportStore {
  /** `user`: undefined without an account. 'gone' when the route or person isn't there for others (any more). */
  add(user: string | undefined, report: Report): Promise<'gone' | undefined>;
  /** For moderators: what waits for them first, what they took down last. */
  list(): Promise<Moderation>;
  decide(act: ModeratorAct): Promise<void>;
  /** How many the moderators have had no mail about. */
  untold(): Promise<number>;
  told(): Promise<void>;
}

type RouteRow = {
  id: string;
  name: string;
  meta: string;
  at: number;
  points: string;
  state: 'hidden' | 'down' | null;
  why: ReportReason | null;
  note: string | null;
  public: string;
  tag: string | null;
};
type PersonRow = AvatarRow & {
  user: string;
  id: string;
  tag: string | null;
  strikes: number;
  stopped: number;
  state: string | null;
};
type ReportRow = { about: string; reason: ReportReason; note: string | null; at: number; user: string | null };

export const d1Reports = (db: D1Database): ReportStore => ({
  async add(user, report) {
    const { reason, note } = report,
      ofRoute = 'route' in report;
    const there = await (ofRoute
      ? db.prepare('SELECT "user", state FROM shared WHERE id = ?1').bind(report.route)
      : db.prepare('SELECT "user", NULL AS state FROM profiles WHERE public = ?1').bind(report.person)
    ).first<{ user: string; state: string | null }>();
    if (!there || (there.state && there.user !== user)) return 'gone';
    if (there.user === user) return; // one's own: it would mean nothing

    // The column it is about, and what stands in it.
    const col = ofRoute ? 'route' : 'person',
      about = ofRoute ? report.route : there.user;
    const id = crypto.randomUUID(),
      at = Date.now();
    if (!user) {
      await db
        .prepare(
          `INSERT INTO reports (id, ${col}, "user", reason, note, at, counts)
           SELECT ?1, ?2, NULL, ?3, ?4, ?5, 0
           WHERE (SELECT COUNT(*) FROM reports WHERE ${col} = ?2 AND "user" IS NULL AND open = 1) < ?6`,
        )
        .bind(id, about, reason, note ?? null, at, NAMELESS)
        .run();
      return;
    }
    const writes = [
      // One per account: a new one takes the place of the last.
      db
        .prepare(
          `INSERT INTO reports (id, ${col}, "user", reason, note, at, counts) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)
           ON CONFLICT (${col}, "user") DO UPDATE SET reason = ?4, note = ?5, at = ?6, told = told * open, open = 1`,
        )
        .bind(id, about, user, reason, note ?? null, at),
    ];
    if (REPORT_REASONS[reason] === 'hide') {
      const enough = `(SELECT COUNT(*) FROM reports WHERE ${col} = ?1 AND reason = ?2 AND open = 1 AND counts = 1) >= ?3`;
      if (!ofRoute)
        writes.push(
          db
            .prepare(`UPDATE profiles SET state = 'hidden' WHERE "user" = ?1 AND state IS NULL AND ${enough}`)
            .bind(about, reason, REPORT_LIMITS.people),
        );
      else
        writes.push(
          db
            .prepare(
              `UPDATE profiles SET strikes = strikes + 1
             WHERE "user" = (SELECT "user" FROM shared WHERE id = ?1 AND state IS NULL) AND ${enough}`,
            )
            .bind(about, reason, REPORT_LIMITS.people),
          db
            .prepare(`UPDATE shared SET state = 'hidden', why = ?2 WHERE id = ?1 AND state IS NULL AND ${enough}`)
            .bind(about, reason, REPORT_LIMITS.people),
        );
    }
    // One transaction: the third report hides the route once, also when two come at the same time.
    await db.batch(writes);
  },

  async list() {
    const { results: rows } = await db
      .prepare(
        `SELECT s.id, s.name, s.meta, s.at, s.points, s.state, s.why, s.note, p.public, p.tag
         FROM shared s JOIN profiles p ON p."user" = s."user"
         WHERE s.state IS NOT NULL OR EXISTS (SELECT 1 FROM reports r WHERE r.route = s.id AND r.open = 1)
         ORDER BY s.state IS 'down', s.state IS NOT 'hidden', s.at DESC LIMIT ?1`,
      )
      .bind(LISTED)
      .all<RouteRow>();
    const { results: persons } = await db
      .prepare(
        `SELECT "user", public AS id, tag, symbol, colour, picture, strikes, stopped, state FROM profiles p
         WHERE public IS NOT NULL AND (stopped = 1 OR strikes >= ?1 OR state = 'hidden'
           OR EXISTS (SELECT 1 FROM reports r WHERE r.person = p."user" AND r.open = 1))
         ORDER BY state IS NOT 'hidden', tag LIMIT 200`,
      )
      .bind(REPORT_LIMITS.strikes)
      .all<PersonRow>();
    const { results: reports } = await db
      .prepare(
        `SELECT COALESCE(route, person) AS about, reason, note, at, "user" FROM reports
         WHERE open = 1 AND COALESCE(route, person) IN (SELECT value FROM json_each(?1)) ORDER BY at DESC LIMIT 1000`,
      )
      .bind(JSON.stringify([...rows.map((r) => r.id), ...persons.map((p) => p.user)]))
      .all<ReportRow>();
    const reportsOn = (about: string): OpenReport[] =>
      reports
        .filter((x) => x.about === about)
        .map((x) => ({
          reason: x.reason,
          ...(x.note && { note: x.note }),
          at: new Date(x.at).toISOString(),
          signedIn: x.user !== null,
        }));
    const marks = await marksOf(
      db,
      rows.map((r) => r.id),
    );
    return {
      routes: rows.map(
        (r): ModeratedRoute => ({
          id: r.id,
          name: r.name,
          ...(JSON.parse(r.meta) as Omit<SharedWords, 'name'>),
          shared: new Date(r.at).toISOString(),
          points: JSON.parse(r.points),
          ...marks(r),
          author: { id: r.public, ...(r.tag && { tag: r.tag }) },
          reports: reportsOn(r.id),
        }),
      ),
      people: persons.map((p) => ({
        id: p.id,
        ...(p.tag && { tag: p.tag }),
        strikes: p.strikes,
        stopped: p.stopped === 1,
        ...avatarOf(p),
        hidden: p.state === 'hidden',
        reports: reportsOn(p.user),
      })),
    };
  },

  async decide(a) {
    if ('person' in a) {
      const to = {
        stop: 'stopped = 1',
        allow: 'stopped = 0, strikes = 0',
        keep: 'state = NULL',
        clear: `state = 'removed', tag = NULL, symbol = NULL, colour = NULL, picture = NULL`,
      }[a.act];
      const writes = [db.prepare(`UPDATE profiles SET ${to} WHERE public = ?1`).bind(a.person)];
      if (a.act === 'keep' || a.act === 'clear')
        // Fine: those who reported it don't count for it again. Taken away: they may, for the next one.
        writes.push(
          db
            .prepare(
              `UPDATE reports SET open = 0, counts = CASE WHEN ?2 THEN 0 ELSE counts END
               WHERE person = (SELECT "user" FROM profiles WHERE public = ?1)`,
            )
            .bind(a.person, a.act === 'keep' ? 1 : 0),
        );
      await db.batch(writes);
      return;
    }
    const looked = db.prepare('UPDATE reports SET open = 0, counts = 0 WHERE route = ?1').bind(a.route);
    const strike = (by: string, was: string) =>
      db
        .prepare(
          `UPDATE profiles SET strikes = max(0, strikes ${by})
           WHERE "user" = (SELECT "user" FROM shared WHERE id = ?1 AND state ${was})`,
        )
        .bind(a.route);
    await db.batch(
      a.act === 'keep'
        ? [
            strike('- 1', 'IS NOT NULL'),
            db.prepare('UPDATE shared SET state = NULL, why = NULL, note = NULL WHERE id = ?1').bind(a.route),
            looked,
          ]
        : [
            strike('+ 1', 'IS NULL'),
            db
              .prepare(`UPDATE shared SET state = 'down', why = ?2, note = ?3 WHERE id = ?1`)
              .bind(a.route, a.reason, a.note ?? null),
            looked,
          ],
    );
  },

  async untold() {
    const row = await db
      .prepare('SELECT COUNT(*) AS n FROM reports WHERE open = 1 AND told = 0')
      .first<{ n: number }>();
    return row?.n ?? 0;
  },
  async told() {
    await db.prepare('UPDATE reports SET told = 1 WHERE open = 1 AND told = 0').run();
  },
});
