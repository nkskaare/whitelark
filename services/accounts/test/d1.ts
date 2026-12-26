// Cloudflare's D1 over Node's own SQLite, in memory: the calls the accounts Worker and its library make, no more.
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

const MIGRATIONS = new URL('../migrations/', import.meta.url);

/** A database with our tables, and the SQLite under it to look into. */
export function memoryD1() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(MIGRATIONS).sort()) db.exec(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
  // D1 numbers its parameters (?1, ?2) or takes them in turn (?): SQLite does both with values in order.
  const prepare = (sql: string, values: SQLInputValue[] = []) => ({
    bind: (...v: SQLInputValue[]) => prepare(sql, v),
    async first() {
      return db.prepare(sql).get(...values) ?? null;
    },
    now() {
      const s = db.prepare(sql);
      if (s.columns().length) return { success: true, results: s.all(...values), meta: { changes: 0, last_row_id: 0 } };
      const { changes, lastInsertRowid } = s.run(...values);
      return { success: true, results: [], meta: { changes: Number(changes), last_row_id: Number(lastInsertRowid) } };
    },
    async all() {
      return this.now();
    },
    async run() {
      return this.all();
    },
  });
  const d1 = {
    prepare,
    // All or nothing, as D1 does it.
    async batch(list: { now(): unknown }[]) {
      db.exec('BEGIN');
      try {
        const done = list.map((s) => s.now());
        db.exec('COMMIT');
        return done;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    exec: async (sql: string) => db.exec(sql),
  };
  return { d1: d1 as unknown as D1Database, db };
}
