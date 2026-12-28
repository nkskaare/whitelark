// Photos on people's own routes (docs/PLAN-route-photos.md): what is known of each in the accounts' database, the pictures in
// a bucket only this Worker reaches. Each one waits until the scanner, a program of its own, has looked at it (scan.ts).
import {
  PHOTO_BYTES,
  PHOTO_LIMITS,
  type PhotoFacts,
  type PhotoState,
  type StoredPhoto,
} from '@whitelark/core/src/routePhotos';

export type Pictures = { large: Uint8Array; small: Uint8Array };
export type PhotoSize = keyof Pictures;
export const isSize = (v: unknown): v is PhotoSize => v === 'large' || v === 'small';
export type NewPhoto = Pictures & { id: string; route: string; facts: PhotoFacts };
/** `other`: another picture has that id. `deleted`: the user deleted it, on another device. `gone`: its route is deleted. */
export type NotKept = 'full' | 'other' | 'deleted' | 'gone';

/** An upload that hasn't finished after this long never will (ms). */
const UNFINISHED = 3_600_000;
const JPEG = { httpMetadata: { contentType: 'image/jpeg' } };
const nameOf = (key: string, size: PhotoSize) => `${key}/${size}.jpg`;

type Row = { id: string; route: string; state: PhotoState; facts: string };
const photo = ({ facts, ...row }: Row): StoredPhoto => ({ ...(JSON.parse(facts) as PhotoFacts), ...row });

/** Of both pictures, the large one first: a verdict is for these bytes. */
async function hashOf({ large, small }: Pictures) {
  const both = new Uint8Array(large.length + small.length);
  both.set(large);
  both.set(small, large.length);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', both));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Every statement for a person names the user, as in items.ts. */
export const d1Photos = (db: D1Database) => ({
  /** Not `reviewed`: none waits for anything. They still do in the database, for when reviewing is turned on. */
  async of(user: string, reviewed: boolean): Promise<StoredPhoto[]> {
    const { results } = await db
      .prepare('SELECT id, route, state, facts FROM photos WHERE "user" = ?1 ORDER BY at, id')
      .bind(user)
      .all<Row>();
    return results.map((r) => photo(reviewed || r.state !== 'waiting' ? r : { ...r, state: 'clear' }));
  },

  /** The ids of those the user deleted. */
  async deleted(user: string): Promise<string[]> {
    const { results } = await db
      .prepare('SELECT id FROM photos_deleted WHERE "user" = ?1 ORDER BY id')
      .bind(user)
      .all<{ id: string }>();
    return results.map((r) => r.id);
  },

  /** What is known of it, never the picture: another one is another photo. False: no such photo. */
  async change(user: string, id: string, facts: PhotoFacts): Promise<boolean> {
    const row = await db
      .prepare('UPDATE photos SET facts = ?3 WHERE "user" = ?1 AND id = ?2 RETURNING id')
      .bind(user, id, JSON.stringify(facts))
      .first();
    return !!row;
  },

  /** Its pictures follow (migrations/0006_photos.sql, clearGone). */
  remove: (user: string, id: string) =>
    db.batch([
      db
        .prepare(
          `INSERT INTO photos_deleted ("user", id) SELECT "user", id FROM photos WHERE "user" = ?1 AND id = ?2
           ON CONFLICT DO NOTHING`,
        )
        .bind(user, id),
      db.prepare('DELETE FROM photos WHERE "user" = ?1 AND id = ?2').bind(user, id),
    ]),

  /** Keeps a new one, waiting. The same one again, when our answer was lost, is fine. */
  async add(bucket: R2Bucket, user: string, p: NewPhoto, now = Date.now()): Promise<NotKept | undefined> {
    const hash = await hashOf(p),
      key = crypto.randomUUID();
    const have = () =>
      db.prepare('SELECT hash FROM photos WHERE "user" = ?1 AND id = ?2').bind(user, p.id).first<{ hash: string }>();
    const before = await have();
    if (before) return before.hash === hash ? undefined : 'other';
    const deleted = () =>
      db.prepare('SELECT 1 FROM photos_deleted WHERE "user" = ?1 AND id = ?2').bind(user, p.id).first();
    if (await deleted()) return 'deleted';

    // On the list of what is to go until it is kept: whatever fails on the way, no picture stays that nobody knows of.
    await db.prepare('INSERT INTO photos_gone (key, at) VALUES (?1, ?2)').bind(key, now).run();
    await Promise.all([
      bucket.put(nameOf(key, 'large'), p.large, JPEG),
      bucket.put(nameOf(key, 'small'), p.small, JPEG),
    ]);
    // The limits are in the statement itself, so that many at once can't pass them together.
    await db.batch([
      db
        .prepare(
          `INSERT INTO photos (key, "user", id, route, hash, size, facts, at)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
           WHERE (SELECT COALESCE(SUM(size), 0) FROM photos WHERE "user" = ?2) + ?6 <= ?9
             AND (SELECT COUNT(*) FROM photos WHERE "user" = ?2 AND route = ?4) < ?10
             AND NOT EXISTS (SELECT 1 FROM photos_deleted WHERE "user" = ?2 AND id = ?3)
             AND NOT EXISTS (SELECT 1 FROM items WHERE "user" = ?2 AND kind = 'route' AND id = ?4 AND deleted = 1)
           ON CONFLICT ("user", id) DO NOTHING`,
        )
        .bind(
          key,
          user,
          p.id,
          p.route,
          hash,
          p.large.length + p.small.length,
          JSON.stringify(p.facts),
          now,
          PHOTO_BYTES.account,
          PHOTO_LIMITS.route,
        ),
      db.prepare('DELETE FROM photos_gone WHERE key = ?1 AND EXISTS (SELECT 1 FROM photos WHERE key = ?1)').bind(key),
    ]);
    const after = await have();
    if (after) return after.hash === hash ? undefined : 'other';
    if (await deleted()) return 'deleted';
    const gone = await db
      .prepare(`SELECT 1 FROM items WHERE "user" = ?1 AND kind = 'route' AND id = ?2 AND deleted = 1`)
      .bind(user, p.route)
      .first();
    return gone ? 'gone' : 'full';
  },

  /** For the one whose it is, also while it waits. A refused one is for nobody. */
  async picture(bucket: R2Bucket, user: string, id: string, size: PhotoSize): Promise<ReadableStream | undefined> {
    const row = await db
      .prepare(`SELECT key FROM photos WHERE "user" = ?1 AND id = ?2 AND state <> 'refused'`)
      .bind(user, id)
      .first<{ key: string }>();
    return row ? (await bucket.get(nameOf(row.key, size)))?.body : undefined;
  },

  /** Takes the pictures of deleted photos out of the bucket. What fails is still on the list, for the next time. */
  async clearGone(bucket: R2Bucket, now = Date.now()) {
    for (;;) {
      const { results } = await db
        .prepare('SELECT key FROM photos_gone WHERE at <= ?1 LIMIT 100')
        .bind(now - UNFINISHED)
        .all<{ key: string }>();
      if (!results.length) return;
      const keys = results.map((r) => r.key);
      await bucket.delete(keys.flatMap((k) => [nameOf(k, 'large'), nameOf(k, 'small')]));
      await db
        .prepare('DELETE FROM photos_gone WHERE key IN (SELECT value FROM json_each(?1))')
        .bind(JSON.stringify(keys))
        .run();
    }
  },
});

/** What the scanner may do: see which photos wait and look at them, and say what it found. Never whose they are, or where. */
export const d1Scan = (db: D1Database) => ({
  /** Up to 100, from the one after `after` ('': from the start). */
  async waiting(after: string): Promise<{ key: string; hash: string }[]> {
    const { results } = await db
      .prepare(`SELECT key, hash FROM photos WHERE state = 'waiting' AND key > ?1 ORDER BY key LIMIT 100`)
      .bind(after)
      .all<{ key: string; hash: string }>();
    return results;
  },

  async picture(bucket: R2Bucket, key: string, size: PhotoSize): Promise<ReadableStream | undefined> {
    const row = await db.prepare(`SELECT key FROM photos WHERE state = 'waiting' AND key = ?1`).bind(key).first();
    return row ? (await bucket.get(nameOf(key, size)))?.body : undefined;
  },

  /** Only a waiting one can become clear; any can be refused, also later. False: no such photo, or it can't. */
  async decide(key: string, hash: string, verdict: 'clear' | 'refused'): Promise<boolean> {
    const row = await db
      .prepare(
        `UPDATE photos SET state = ?3 WHERE key = ?1 AND hash = ?2
         AND (state = 'waiting' OR state = ?3 OR ?3 = 'refused') RETURNING key`,
      )
      .bind(key, hash, verdict)
      .first();
    return !!row;
  },
});
