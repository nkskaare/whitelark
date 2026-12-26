// How often something may be asked, counted in the accounts' database. Who asked is kept only as a keyed hash.
const enc = new TextEncoder();

/** HMAC-SHA-256 in hex: without the secret, neither an IP address nor a six-digit code can be found by trying them all. */
export async function keyedHash(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(value)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** At most `max` times in `seconds`. */
export type Limit = { name: string; max: number; seconds: number };

/**
 * Counts one more, in one statement (D1 has no transactions to hold a read and a write together). Answers the seconds
 * to wait when it is one too many, else 0.
 */
export async function take(db: D1Database, secret: string, limit: Limit, who: string, now = Date.now()) {
  const row = await db
    .prepare(
      `INSERT INTO limits (key, count, until) VALUES (?1, 1, ?2)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN until <= ?3 THEN 1 ELSE count + 1 END,
         until = CASE WHEN until <= ?3 THEN ?2 ELSE until END
       RETURNING count, until`,
    )
    .bind(await keyedHash(secret, `limit:${limit.name}:${who}`), now + limit.seconds * 1000, now)
    .first<{ count: number; until: number }>();
  return row && row.count > limit.max ? Math.max(1, Math.ceil((row.until - now) / 1000)) : 0;
}

/**
 * Forgets what is past its time: counts, codes never used (the address of someone who may never have signed in is with
 * them) and sessions. The library only clears those that are asked for again.
 */
export const forgetOld = (db: D1Database, now = Date.now()) =>
  db.batch([
    db.prepare('DELETE FROM limits WHERE until <= ?1').bind(now),
    ...['verification', 'session'].map((table) =>
      db.prepare(`DELETE FROM ${table} WHERE expiresAt <= ?1`).bind(new Date(now).toISOString()),
    ),
  ]);
