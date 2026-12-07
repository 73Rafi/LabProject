import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const schema = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

// node:sqlite rejects undefined and booleans as parameters; normalise them.
const clean = (params) =>
  params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));

/**
 * Opens the database and returns a small data-access wrapper:
 * all/get/run with positional parameters, a prepared-statement cache and tx().
 */
export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') raw.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  raw.exec(schema);

  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      s = raw.prepare(sql);
      cache.set(sql, s);
    }
    return s;
  };
  let depth = 0;

  return {
    raw,
    all: (sql, ...params) => stmt(sql).all(...clean(params)),
    get: (sql, ...params) => stmt(sql).get(...clean(params)),
    run: (sql, ...params) => {
      const r = stmt(sql).run(...clean(params));
      return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    exec: (sql) => raw.exec(sql),
    /** Runs fn inside one transaction; nested calls join the outer transaction. */
    tx(fn) {
      if (depth > 0) return fn();
      raw.exec('BEGIN IMMEDIATE');
      depth = 1;
      try {
        const out = fn();
        raw.exec('COMMIT');
        return out;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      } finally {
        depth = 0;
      }
    },
    close: () => raw.close(),
  };
}

/** Builds "?, ?, ?" for an IN (...) list. */
export const placeholders = (list) => list.map(() => '?').join(', ');
