/**
 * What the server does, and it does it only for the live wallpaper:
 *
 *   GET    /w/<secret>.png?size=…   draw the wallpaper as it is today
 *   PUT    /w/<record id>           store an encrypted calendar (needs the edit key)
 *   DELETE /w/<record id>           remove it (needs the edit key)
 *
 * Everything else is the static site, passed straight to the asset server.
 * See src/wallpaper/codec.ts for what is stored and who can read it.
 */
import { editHashOf, MAX_BLOB_BYTES, MIN_BLOB_BYTES, recordIdOf, SECRET, TOKEN_43, unseal } from '../src/wallpaper/codec';
import { parseOptions, pictureRequest, todayIn } from '../src/wallpaper/options';
import { drawWallpaper, fits } from '../src/wallpaper/picture';

/** The parts of Cloudflare's bindings this uses, so the tests can stand in for them. */
export interface WallpaperStore {
  getWithMetadata(key: string, type: 'arrayBuffer'): Promise<{ value: ArrayBuffer | null; metadata: unknown }>;
  put(key: string, value: ArrayBuffer | ArrayBufferView, options: { expirationTtl: number; metadata: RecordNote }): Promise<void>;
  delete(key: string): Promise<void>;
}
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  WALLPAPERS: WallpaperStore;
  READS?: RateLimiter;
  WRITES?: RateLimiter;
}
export interface Context {
  waitUntil(promise: Promise<unknown>): void;
}

/** Kept beside each record, readable without the secret. */
export interface RecordNote {
  /** Hash of the edit key. */
  h: string;
  /** The month the record was last written, `YYYY-MM`: when its time to live was last renewed. */
  m: string;
  /** Set once a picture has been drawn from the record: some device uses it. */
  f?: 1;
}

/**
 * A record nobody writes or fetches for this long is removed. Fetching renews
 * it, so a wallpaper in daily use lasts as long as it is used.
 */
export const KEEP_SECONDS = 400 * 24 * 60 * 60;

/**
 * Until a picture has been drawn from it, a record is kept for less. Anyone
 * can store one, so this is what clears away uploads that were never
 * wallpapers. The app sends a real one again every 30 days, which is well
 * inside this, so a wallpaper waiting for its device to be set up stays.
 */
export const KEEP_UNUSED_SECONDS = 60 * 24 * 60 * 60;

const HEADERS = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};

/** Never a picture: a shortcut that gets one of these stops, and the old wallpaper stays. */
export const say = (status: number, message: string, extra: Record<string, string> = {}): Response =>
  new Response(`${message}\n`, { status, headers: { ...HEADERS, 'content-type': 'text/plain; charset=utf-8', ...extra } });

const done = (): Response => new Response(null, { status: 204, headers: HEADERS });

const monthOf = (now: Date): string => now.toISOString().slice(0, 7);

const isNote = (value: unknown): value is RecordNote =>
  typeof value === 'object' && value !== null && typeof (value as RecordNote).h === 'string' && typeof (value as RecordNote).m === 'string';

async function allowed(limiter: RateLimiter | undefined, request: Request): Promise<boolean> {
  if (!limiter) return true;
  const { success } = await limiter.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' });
  return success;
}

const TOO_SMALL = 'That screen is too small to hold this calendar.';

const SLOW_DOWN = () => say(429, 'Too many requests. Try again in a minute.', { 'retry-after': '60' });

/** The body, or null if it is larger than `limit`. Stops reading as soon as it is. */
async function readUpTo(request: Request, limit: number): Promise<Uint8Array | null> {
  if (Number(request.headers.get('content-length') ?? 0) > limit) return null;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done: finished, value } = await reader.read();
    if (finished) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.length;
  }
  return body;
}

/** Compare two hashes without stopping at the first difference. */
function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

async function picture(request: Request, url: URL, secret: string, env: Env, context: Context, now: Date): Promise<Response> {
  const parsed = parseOptions(url.searchParams);
  if ('problem' in parsed) return say(400, parsed.problem);
  if (!(await allowed(env.READS, request))) return SLOW_DOWN();

  const id = await recordIdOf(secret);
  const { value, metadata } = await env.WALLPAPERS.getWithMetadata(id, 'arrayBuffer');
  if (!value || !isNote(metadata)) return say(404, 'There is no wallpaper at this address.');

  const data = await unseal(secret, new Uint8Array(value));
  if (!data) return say(422, 'This wallpaper cannot be read. Open the app on the device that made it to send it again.');

  const size = pictureRequest(parsed.options);
  const headers = { ...HEADERS, 'content-type': 'image/png', 'content-disposition': 'inline; filename="life-in-weeks.png"' };
  if (request.method === 'HEAD') {
    // Whether there would be a picture, without the work of drawing one.
    return fits(data, size) ? new Response(null, { headers }) : say(400, TOO_SMALL);
  }

  const png = drawWallpaper(data, size, todayIn(parsed.timeZone, now));
  if (!png) return say(400, TOO_SMALL);

  // A record in use must not expire. Rewriting is the only way to renew one,
  // so it is done at most once a month. The app could be saving a newer copy
  // at this same moment and lose to this rewrite; it sends again the next time
  // the calendar changes or the app is opened after a month.
  // The first picture drawn also marks the record as in use, which is what earns it the longer life.
  if (metadata.m !== monthOf(now) || metadata.f !== 1) {
    context.waitUntil(
      env.WALLPAPERS.put(id, value, { expirationTtl: KEEP_SECONDS, metadata: { h: metadata.h, m: monthOf(now), f: 1 } }).catch(() => {})
    );
  }

  return new Response(png as BodyInit, { headers: { ...headers, 'content-length': String(png.length) } });
}

async function editKeyHash(request: Request): Promise<string | null> {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '');
  return match ? editHashOf(match[1]) : null;
}

async function store(request: Request, id: string, env: Env, now: Date): Promise<Response> {
  const hash = await editKeyHash(request);
  if (!hash) return say(401, 'An edit key is needed.');
  if (!(await allowed(env.WRITES, request))) return SLOW_DOWN();

  const body = await readUpTo(request, MAX_BLOB_BYTES);
  if (!body) return say(413, 'That is too large to be a wallpaper.');
  if (body.length < MIN_BLOB_BYTES) return say(400, 'That is not a wallpaper.');

  const { value, metadata } = await env.WALLPAPERS.getWithMetadata(id, 'arrayBuffer');
  if (value && (!isNote(metadata) || !sameHash(metadata.h, hash))) return say(403, 'That edit key does not match this wallpaper.');

  const inUse = Boolean(value) && isNote(metadata) && metadata.f === 1;
  await env.WALLPAPERS.put(id, body, {
    expirationTtl: inUse ? KEEP_SECONDS : KEEP_UNUSED_SECONDS,
    metadata: inUse ? { h: hash, m: monthOf(now), f: 1 } : { h: hash, m: monthOf(now) },
  });
  return done();
}

async function remove(request: Request, id: string, env: Env): Promise<Response> {
  const hash = await editKeyHash(request);
  if (!hash) return say(401, 'An edit key is needed.');
  if (!(await allowed(env.WRITES, request))) return SLOW_DOWN();

  const { value, metadata } = await env.WALLPAPERS.getWithMetadata(id, 'arrayBuffer');
  if (!value) return done(); // already gone: the same result
  if (!isNote(metadata) || !sameHash(metadata.h, hash)) return say(403, 'That edit key does not match this wallpaper.');

  await env.WALLPAPERS.delete(id);
  return done();
}

export async function handle(request: Request, env: Env, context: Context, now: Date = new Date()): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname !== '/w' && !url.pathname.startsWith('/w/')) return env.ASSETS.fetch(request);

  const name = url.pathname.slice(3);
  const png = /^([^/]+)\.png$/.exec(name);
  if (png) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return say(405, 'Only GET.', { allow: 'GET, HEAD' });
    if (!SECRET.test(png[1])) return say(404, 'There is no wallpaper at this address.');
    const response = await picture(request, url, png[1], env, context, now);
    return request.method === 'HEAD' ? new Response(null, { status: response.status, headers: response.headers }) : response;
  }

  if (TOKEN_43.test(name)) {
    if (request.method === 'PUT') return store(request, name, env, now);
    if (request.method === 'DELETE') return remove(request, name, env);
    return say(405, 'Only PUT and DELETE.', { allow: 'PUT, DELETE' });
  }

  return say(404, 'There is no wallpaper at this address.');
}
