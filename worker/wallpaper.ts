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
import { Database, dayOf, findRecord, NOTE_FETCH_EVERY_DAYS, noteFetch, removeRecord, storeRecord } from './records';

/** The parts of Cloudflare's bindings this uses, so the tests can stand in for them. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DB: Database;
  READS?: RateLimiter;
  WRITES?: RateLimiter;
}
export interface Context {
  waitUntil(promise: Promise<unknown>): void;
}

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

/**
 * Who a request is counted against. One IPv4 address is one customer, near
 * enough. One IPv6 customer is handed a whole /64 and can use any address in
 * it, so they are counted by the network: its first four groups.
 */
export function clientOf(request: Request): string {
  const address = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (!address.includes(':')) return address;
  const [head, tail] = address.toLowerCase().split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const last = tail ? tail.split(':') : [];
    // An IPv4 address written at the end stands for two groups.
    const lastLength = last.length + (tail.includes('.') ? 1 : 0);
    while (groups.length + lastLength < 8) groups.push('0');
    groups.push(...last);
  }
  return groups.slice(0, 4).map(group => group.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

async function allowed(limiter: RateLimiter | undefined, request: Request): Promise<boolean> {
  if (!limiter) return true;
  const { success } = await limiter.limit({ key: clientOf(request) });
  return success;
}

const NOT_YOURS = 'That edit key does not match this wallpaper.';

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

async function picture(request: Request, url: URL, secret: string, env: Env, context: Context, now: Date): Promise<Response> {
  const parsed = parseOptions(url.searchParams);
  if ('problem' in parsed) return say(400, parsed.problem);
  if (!(await allowed(env.READS, request))) return SLOW_DOWN();

  const id = await recordIdOf(secret);
  const found = await findRecord(env.DB, id);
  if (!found) return say(404, 'There is no wallpaper at this address.');

  const data = await unseal(secret, found.blob);
  if (!data) return say(422, 'This wallpaper cannot be read. Open the app on the device that made it to send it again.');

  const size = pictureRequest(parsed.options);
  const headers = { ...HEADERS, 'content-type': 'image/png', 'content-disposition': 'inline; filename="life-in-weeks.png"' };
  if (request.method === 'HEAD') {
    // Whether there would be a picture, without the work of drawing one.
    return fits(data, size) ? new Response(null, { headers }) : say(400, TOO_SMALL);
  }

  const png = drawWallpaper(data, size, todayIn(parsed.timeZone, now));
  if (!png) return say(400, TOO_SMALL);

  // A wallpaper in use must not be cleared away, so the fetch is noted: the
  // first time, which is what earns the longer life, and about monthly after.
  if (found.fetched === 0 || dayOf(now) - found.fetched >= NOTE_FETCH_EVERY_DAYS) {
    context.waitUntil(noteFetch(env.DB, id, now).catch(() => {}));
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

  const stored = await storeRecord(env.DB, id, body, hash, now);
  if (stored === 'not yours') return say(403, NOT_YOURS);
  if (stored === 'full for today') {
    return say(503, 'The server has taken in all the new wallpapers it can for today. Try again tomorrow.', { 'retry-after': '3600' });
  }
  return done();
}

async function remove(request: Request, id: string, env: Env): Promise<Response> {
  const hash = await editKeyHash(request);
  if (!hash) return say(401, 'An edit key is needed.');
  if (!(await allowed(env.WRITES, request))) return SLOW_DOWN();

  // Already gone is the same result as removed: the app retries removals it is not sure arrived.
  return (await removeRecord(env.DB, id, hash)) ? done() : say(403, NOT_YOURS);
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
