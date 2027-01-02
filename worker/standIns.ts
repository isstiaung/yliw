/**
 * Stand-ins for Cloudflare's bindings, for the tests and for the server the
 * browser tests run against. Not part of the Worker.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Database, Statement } from './records';
import type { RateLimiter } from './wallpaper';

export interface StoredRow {
  blob: Uint8Array;
  edit: string;
  written: number;
  fetched: number;
}
export interface LocalDatabase extends Database {
  sqlite: DatabaseSync;
  /** What is stored, for a test to look at. */
  records: { get(id: string): StoredRow | undefined; has(id: string): boolean; keys(): string[]; readonly size: number };
}

/** The migration files in a folder, in order, as one piece of SQL. */
export const schemaIn = (folder: string): string =>
  readdirSync(folder).filter(name => name.endsWith('.sql')).sort().map(name => readFileSync(join(folder, name), 'utf8')).join('\n');

/**
 * D1 is SQLite, and so is this: Node's own, in memory, behind the part of
 * D1's interface the Worker uses. `schema` is the text of the migration files.
 */
export function localDatabase(schema: string): LocalDatabase {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  const row = (id: string) => sqlite.prepare('SELECT blob, edit, written, fetched FROM wallpapers WHERE id = ?').get(id) as unknown as StoredRow | undefined;
  const records = {
    get: row,
    has: (id: string) => row(id) !== undefined,
    keys: () => (sqlite.prepare('SELECT id FROM wallpapers ORDER BY id').all() as Array<{ id: string }>).map(found => found.id),
    get size() {
      return Number((sqlite.prepare('SELECT count(*) AS n FROM wallpapers').get() as { n: number }).n);
    },
  };
  const statement = (sql: string, values: unknown[]): Statement => ({
    bind: (...bound) => statement(sql, bound),
    async first<T>() {
      const row = sqlite.prepare(sql).get(...(values as never[])) as Record<string, unknown> | undefined;
      if (!row) return null;
      // D1 hands a BLOB back as an array of numbers, not as bytes.
      for (const [key, value] of Object.entries(row)) if (value instanceof Uint8Array) row[key] = Array.from(value);
      return { ...row } as T;
    },
    async run() {
      const { changes } = sqlite.prepare(sql).run(...(values as never[]));
      return { meta: { changes: Number(changes) } };
    },
  });
  return { sqlite, records, prepare: sql => statement(sql, []) };
}

/** Allows `limit` calls for each key, then refuses until reset. */
export class MemoryLimiter implements RateLimiter {
  readonly counts = new Map<string, number>();
  constructor(private readonly max: number) {}

  async limit({ key }: { key: string }) {
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return { success: count <= this.max };
  }

  reset() {
    this.counts.clear();
  }
}
