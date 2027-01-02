/**
 * Where the encrypted calendars are kept: one row each, in Cloudflare D1.
 *
 * Every change is a single statement that says what must be true for it to
 * happen, so two requests arriving together cannot undo each other: an upload
 * cannot be overwritten by an older copy, and a removed row cannot come back.
 */

/** The part of Cloudflare D1 this uses, so the tests can stand in for it. */
export interface Database {
  prepare(sql: string): Statement;
}
export interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<{ meta: { changes: number } }>;
}

/**
 * A wallpaper some device fetches is kept for as long as it is fetched, and
 * this many days after the last time it was fetched or stored.
 */
export const KEEP_DAYS = 400;

/**
 * Until a picture has been drawn from it, a row is kept for less. Anyone can
 * store one, so this is what clears away uploads that were never wallpapers.
 * The app sends a real one again every 30 days, which is well inside this,
 * so a wallpaper waiting for its device to be set up stays.
 */
export const KEEP_UNUSED_DAYS = 60;

/** A fetch is noted at most this often: one small write a month for each wallpaper in use. */
export const NOTE_FETCH_EVERY_DAYS = 30;

/**
 * The new bytes taken in per day, over all wallpapers. Rows are removed after
 * KEEP_DAYS at the latest, so however hard someone tries to fill the database
 * it levels off at about 400 MB, inside the 500 MB a free D1 database holds.
 * A calendar is usually under a kilobyte: this is room for a thousand new
 * ones a day.
 */
export const DAILY_INTAKE_BYTES = 1024 * 1024;

/** What a new row counts as at least, whatever its size: a row has a cost of its own. */
export const NEW_ROW_BYTES = 1024;

/** Days since 1970, by the server's clock (UTC). */
export const dayOf = (now: Date): number => Math.floor(now.getTime() / 86_400_000);

export interface Found {
  blob: Uint8Array;
  /** The day a picture was last noted as drawn from it, 0 if never. */
  fetched: number;
}

export async function findRecord(db: Database, id: string): Promise<Found | null> {
  // D1 gives a BLOB back as a plain array of numbers.
  const row = await db.prepare('SELECT blob, fetched FROM wallpapers WHERE id = ?1').bind(id).first<{ blob: ArrayLike<number> | ArrayBuffer; fetched: number }>();
  return row ? { blob: new Uint8Array(row.blob), fetched: row.fetched } : null;
}

/**
 * Note that a picture was drawn today. Only the note is written, never the
 * calendar, and only if the row is still there: fetching cannot bring back
 * what was removed or undo what was just stored.
 */
export async function noteFetch(db: Database, id: string, now: Date): Promise<void> {
  await db.prepare('UPDATE wallpapers SET fetched = ?2 WHERE id = ?1 AND fetched < ?2').bind(id, dayOf(now)).run();
}

export type Stored = 'stored' | 'not yours' | 'full for today';

/** Store a calendar under `id`, which is free to whoever comes first and after that belongs to their edit key. */
export async function storeRecord(db: Database, id: string, blob: Uint8Array, editHash: string, now: Date): Promise<Stored> {
  const day = dayOf(now);
  const before = await db
    .prepare('SELECT (SELECT edit FROM wallpapers WHERE id = ?1) AS edit, (SELECT length(blob) FROM wallpapers WHERE id = ?1) AS size, (SELECT bytes FROM intake WHERE day = ?2) AS taken')
    .bind(id, day)
    .first<{ edit: string | null; size: number | null; taken: number | null }>();
  // A plain comparison: what is compared is a hash of the key, and knowing the hash does not give the key.
  if (before?.edit && before.edit !== editHash) return 'not yours';

  // Only what is new counts against the day: sending the same calendar again is free.
  const added = before?.edit ? blob.length - (before.size ?? 0) : Math.max(blob.length, NEW_ROW_BYTES);
  if (added > 0) {
    if ((before?.taken ?? 0) + added > DAILY_INTAKE_BYTES) return 'full for today';
    await db.prepare('INSERT INTO intake (day, bytes) VALUES (?1, ?2) ON CONFLICT (day) DO UPDATE SET bytes = bytes + excluded.bytes').bind(day, added).run();
  }

  // The key is checked again in the statement that writes: if someone else took
  // the id since it was looked up, nothing changes. The note of the last fetch is left alone.
  const { meta } = await db
    .prepare('INSERT INTO wallpapers (id, blob, edit, written) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (id) DO UPDATE SET blob = excluded.blob, written = excluded.written WHERE wallpapers.edit = excluded.edit')
    .bind(id, blob, editHash, day)
    .run();
  return meta.changes > 0 ? 'stored' : 'not yours';
}

/** Remove a row. False if it is there and belongs to another edit key; true if it is gone, whether or not it ever existed. */
export async function removeRecord(db: Database, id: string, editHash: string): Promise<boolean> {
  const { meta } = await db.prepare('DELETE FROM wallpapers WHERE id = ?1 AND edit = ?2').bind(id, editHash).run();
  if (meta.changes > 0) return true;
  return (await db.prepare('SELECT 1 AS there FROM wallpapers WHERE id = ?1').bind(id).first()) === null;
}

/** Remove what has outstayed its time. Run once a day. */
export async function sweep(db: Database, now: Date): Promise<number> {
  const day = dayOf(now);
  const { meta } = await db
    .prepare('DELETE FROM wallpapers WHERE (fetched = 0 AND written < ?1) OR (fetched > 0 AND written < ?2 AND fetched < ?2)')
    .bind(day - KEEP_UNUSED_DAYS, day - KEEP_DAYS)
    .run();
  await db.prepare('DELETE FROM intake WHERE day < ?1').bind(day).run();
  return meta.changes;
}
