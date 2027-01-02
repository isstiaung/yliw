import { beforeEach, describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { editHashOf, newEditKey, newSecret, recordIdOf, seal } from '../src/wallpaper/codec';
import { DEFAULT_COLOURS, WallpaperData } from '../src/wallpaper/data';
import { MAX_BLOB_BYTES } from '../src/wallpaper/codec';
import { fileURLToPath } from 'node:url';
import { clientOf, Env, handle } from './wallpaper';
import { DAILY_INTAKE_BYTES, dayOf, KEEP_DAYS, KEEP_UNUSED_DAYS, sweep } from './records';
import { localDatabase, LocalDatabase, MemoryLimiter, schemaIn } from './standIns';

const SCHEMA = schemaIn(fileURLToPath(new URL('../migrations', import.meta.url)));

const ALEX: WallpaperData = {
  birthDate: '1990-03-12',
  endAge: 90,
  colours: DEFAULT_COLOURS,
  events: [{ start: '2018-01-08', end: '2021-11-26', colour: '#c05a2e', ongoing: false }],
};
const NOW = new Date('2026-09-30T12:00:00Z');
const ORIGIN = 'https://yliw.example';

let store: LocalDatabase;
let env: Env;
let pending: Promise<unknown>[];
const context = { waitUntil: (promise: Promise<unknown>) => { pending.push(promise); } };

beforeEach(() => {
  store = localDatabase(SCHEMA);
  pending = [];
  env = { ASSETS: { fetch: async () => new Response('the static site') }, DB: store };
});

/** Bytes as a request body: the DOM types want a cast for a plain Uint8Array. */
const body = (bytes: Uint8Array) => bytes as unknown as BodyInit;

const call = (path: string, init: RequestInit & { ip?: string } = {}, now = NOW) => {
  const headers = new Headers(init.headers);
  headers.set('cf-connecting-ip', init.ip ?? '203.0.113.7');
  return handle(new Request(`${ORIGIN}${path}`, { ...init, headers }), env, context, now);
};

async function publish(data: WallpaperData = ALEX, now = NOW) {
  const secret = newSecret();
  const editKey = newEditKey();
  const id = await recordIdOf(secret);
  const response = await call(`/w/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${editKey}` }, body: body(await seal(secret, data)) }, now);
  expect(response.status).toBe(204);
  return { secret, editKey, id };
}

const size = (png: Uint8Array) => {
  const view = new DataView(png.buffer, png.byteOffset);
  return [view.getUint32(16), view.getUint32(20)];
};

describe('the site', () => {
  it('passes everything that is not a wallpaper to the static files', async () => {
    for (const path of ['/', '/calendar', '/wallpaper', '/walrus', '/_next/static/x.js', '/w.png', '/wx/y']) {
      const response = await call(path);
      expect(await response.text(), path).toBe('the static site');
    }
  });
});

describe('fetching the picture', () => {
  it('draws the stored calendar at the size asked for', async () => {
    const { secret } = await publish();
    const response = await call(`/w/${secret}.png?size=1179x2556`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    const png = new Uint8Array(await response.arrayBuffer());
    expect(response.headers.get('content-length')).toBe(String(png.length));
    expect(size(png)).toEqual([1179, 2556]);
    expect(png.length).toBeLessThan(200_000);
  });

  it('is never cached, indexed, or sent on as a referrer', async () => {
    const { secret } = await publish();
    for (const path of [`/w/${secret}.png?size=1179x2556`, `/w/${newSecret()}.png?size=1179x2556`, '/w/nothing']) {
      const { headers } = await call(path);
      expect(headers.get('cache-control'), path).toBe('no-store');
      expect(headers.get('x-robots-tag'), path).toBe('noindex, nofollow');
      expect(headers.get('referrer-policy'), path).toBe('no-referrer');
      expect(headers.get('x-content-type-options'), path).toBe('nosniff');
    }
  });

  it('moves this week forward as the days pass, by the clock of the time zone in the address', async () => {
    const { secret } = await publish({ ...ALEX, birthDate: '2026-01-01', events: [] });
    const pixels = async (tz: string, at: string) => {
      const response = await call(`/w/${secret}.png?size=640x1136&tz=${tz}`, {}, new Date(at));
      const png = new Uint8Array(await response.arrayBuffer());
      const view = new DataView(png.buffer);
      let offset = 8;
      for (;;) {
        const length = view.getUint32(offset);
        if (String.fromCharCode(...png.subarray(offset + 4, offset + 8)) === 'IDAT') return inflateSync(png.subarray(offset + 8, offset + 8 + length)).toString('base64');
        offset += 12 + length;
      }
    };
    // 2026-01-07 is the last day of week 1; the 8th starts week 2.
    const week1 = await pixels('UTC', '2026-01-07T10:00:00Z');
    expect(await pixels('UTC', '2026-01-07T23:59:00Z')).toBe(week1);
    const week2 = await pixels('UTC', '2026-01-08T00:01:00Z');
    expect(week2).not.toBe(week1);
    // At 20:00 UTC on the 7th it is already the 8th in Kolkata, and still the 7th in Los Angeles.
    expect(await pixels('Asia/Kolkata', '2026-01-07T20:00:00Z')).toBe(week2);
    expect(await pixels('America/Los_Angeles', '2026-01-08T06:00:00Z')).toBe(week1);
  });

  it('answers with words, never a picture, when there is nothing to draw', async () => {
    const { secret } = await publish();
    const cases: Array<[string, number]> = [
      [`/w/${newSecret()}.png?size=1179x2556`, 404],
      [`/w/${secret.slice(1)}.png?size=1179x2556`, 404],
      [`/w/${secret}x.png?size=1179x2556`, 404],
      [`/w/${secret}.png`, 400],
      [`/w/${secret}.png?size=99999x99999`, 400],
      [`/w/${secret}.png?size=1179x2556&at=nowhere`, 400],
      [`/w/${secret}.png?size=1179x2556&tz=Nowhere/Land`, 400],
      [`/w/${secret}.jpg?size=1179x2556`, 404],
      [`/w/${secret}`, 404],
      ['/w', 404],
      ['/w/', 404],
      ['/w/a/b.png', 404],
      ['/w/..%2F..%2Fetc.png', 404],
    ];
    for (const [path, status] of cases) {
      const response = await call(path);
      expect(response.status, path).toBe(status);
      expect(response.headers.get('content-type'), path).toContain('text/plain');
    }
  });

  it('says the screen is too small rather than drawing nothing', async () => {
    const { secret } = await publish({ ...ALEX, endAge: 120 });
    const response = await call(`/w/${secret}.png?size=320x320`);
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('too small');
  });

  it('refuses a record that is not a wallpaper, whoever stored it', async () => {
    const secret = newSecret();
    const editKey = newEditKey();
    const id = await recordIdOf(secret);
    const junk = crypto.getRandomValues(new Uint8Array(500));
    expect((await call(`/w/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${editKey}` }, body: body(junk) })).status).toBe(204);
    expect((await call(`/w/${secret}.png?size=1179x2556`)).status).toBe(422);

    // Properly encrypted, but not wallpaper data: a thousand-year calendar.
    const other = newSecret();
    const sealed = await seal(other, { ...ALEX, endAge: 1000 });
    await call(`/w/${await recordIdOf(other)}`, { method: 'PUT', headers: { authorization: `Bearer ${editKey}` }, body: body(sealed) });
    expect((await call(`/w/${other}.png?size=1179x2556`)).status).toBe(422);
  });

  it('answers HEAD like GET, without the picture', async () => {
    const { secret } = await publish();
    const response = await call(`/w/${secret}.png?size=1179x2556`, { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect((await response.arrayBuffer()).byteLength).toBe(0);
    expect((await call(`/w/${secret}.png?size=1179x2556`, { method: 'POST' })).status).toBe(405);
  });

  it('answers HEAD without drawing, and with the same verdicts', async () => {
    const { secret } = await publish({ ...ALEX, endAge: 120 });
    // Nothing is drawn, so there is no length to give, and asking does not count as using the wallpaper.
    const head = await call(`/w/${secret}.png?size=5120x2880`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.headers.get('content-length')).toBeNull();
    expect(pending).toHaveLength(0);

    const statuses = async (query: string) => {
      const path = `/w/${secret}.png?${query}`;
      return [(await call(path)).status, (await call(path, { method: 'HEAD' })).status];
    };
    expect(await statuses('size=1179x2556')).toEqual([200, 200]);
    expect(await statuses('size=320x320')).toEqual([400, 400]);
    expect(await statuses('size=1x1')).toEqual([400, 400]);
    expect((await call(`/w/${newSecret()}.png?size=1179x2556`, { method: 'HEAD' })).status).toBe(404);

  });

  it('draws the largest data anyone could store, at the largest size', async () => {
    const events = Array.from({ length: 1000 }, (_, i) => ({ start: '1900-01-01', end: '2200-01-01', colour: `#${(i * 16000 + 17).toString(16).padStart(6, '0')}`, ongoing: i % 2 === 0 }));
    const { secret } = await publish({ ...ALEX, endAge: 120, events });
    const started = performance.now();
    const response = await call(`/w/${secret}.png?size=5120x2880`);
    expect(response.status).toBe(200);
    expect(size(new Uint8Array(await response.arrayBuffer()))).toEqual([5120, 2880]);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

const DAY = 86_400_000;
const later = (days: number, from = NOW) => new Date(from.getTime() + days * DAY);
const settle = async () => {
  await Promise.all(pending);
  pending = [];
};

describe('keeping a record alive', () => {
  it('clears away a record no device has fetched after 60 days, and one in use after 400', async () => {
    const { secret, editKey, id } = await publish();
    expect(store.records.get(id)).toMatchObject({ written: dayOf(NOW), fetched: 0 });

    // Sending junk, as anyone can, does not make it a wallpaper in use.
    const junk = await recordIdOf(newSecret());
    await call(`/w/${junk}`, { method: 'PUT', headers: { authorization: `Bearer ${editKey}` }, body: body(new Uint8Array(64)) });
    // Nor does asking for a picture it cannot give.
    const junkSecret = newSecret();
    await call(`/w/${await recordIdOf(junkSecret)}`, { method: 'PUT', headers: { authorization: `Bearer ${editKey}` }, body: body(new Uint8Array(64)) });
    expect((await call(`/w/${junkSecret}.png?size=1179x2556`)).status).toBe(422);
    expect(pending).toHaveLength(0);

    const { secret: real, editKey: key, id: used } = await publish();
    expect((await call(`/w/${real}.png?size=1179x2556`)).status).toBe(200);
    await settle();
    expect(store.records.get(used)).toMatchObject({ fetched: dayOf(NOW) });
    // It stays in use when the calendar changes.
    await call(`/w/${used}`, { method: 'PUT', headers: { authorization: `Bearer ${key}` }, body: body(await seal(real, ALEX)) }, later(3));
    expect(store.records.get(used)).toMatchObject({ written: dayOf(NOW) + 3, fetched: dayOf(NOW) });

    // To the day: kept on the last day, gone the next.
    expect(await sweep(store, later(KEEP_UNUSED_DAYS))).toBe(0);
    expect(store.records.size).toBe(4);
    expect(await sweep(store, later(KEEP_UNUSED_DAYS + 1))).toBe(3);
    expect(store.records.keys()).toEqual([used]);
    expect((await call(`/w/${secret}.png?size=1179x2556`)).status).toBe(404);

    expect(await sweep(store, later(3 + KEEP_DAYS))).toBe(0);
    expect(await sweep(store, later(3 + KEEP_DAYS + 1))).toBe(1);
    expect(store.records.size).toBe(0);
  });

  it('keeps a wallpaper waiting for its device as long as the app sends it again', async () => {
    const { editKey, id, secret } = await publish();
    const again = (now: Date) => call(`/w/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${editKey}` }, body: body(new Uint8Array(64)) }, now);
    for (let days = 30; days <= 300; days += 30) {
      expect((await again(later(days))).status).toBe(204);
      await sweep(store, later(days + 29));
      expect(store.records.has(id), `day ${days}`).toBe(true);
    }
    expect(secret).toBeTruthy();
  });

  it('stores nothing larger than the largest calendar there can be', async () => {
    const events = Array.from({ length: 1000 }, () => ({ start: '1990-03-12', end: '2110-03-12', colour: '#c05a2e', ongoing: false }));
    const largest = await seal(newSecret(), { ...ALEX, endAge: 120, events });
    expect(largest.length).toBeLessThanOrEqual(MAX_BLOB_BYTES);
    expect(largest.length).toBeGreaterThan(MAX_BLOB_BYTES * 0.9); // the cap is a cap, not slack
  });

  it('notes that a wallpaper is fetched the first time and once a month after, and writes nothing else', async () => {
    const { secret, id } = await publish();
    const before = store.records.get(id)!;
    const fetch = (now: Date) => call(`/w/${secret}.png?size=1179x2556`, {}, now);

    await fetch(NOW);
    expect(pending).toHaveLength(1);
    await settle();
    expect(store.records.get(id)).toEqual({ ...before, fetched: dayOf(NOW) });

    // Every day for a month: nothing is written.
    for (let days = 0; days < 30; days++) await fetch(later(days));
    expect(pending).toHaveLength(0);

    await fetch(later(30));
    expect(pending).toHaveLength(1);
    await settle();
    expect(store.records.get(id)).toEqual({ ...before, fetched: dayOf(NOW) + 30 });

    // Fetched daily, it is never cleared away, however long ago it was stored.
    for (let days = 31; days < 3 * KEEP_DAYS; days++) {
      if (days % 7 === 0) await fetch(later(days));
      await settle();
      await sweep(store, later(days));
    }
    expect(store.records.get(id)).toMatchObject({ blob: before.blob, written: dayOf(NOW) });
  });
});

describe('requests that arrive together', () => {
  it('a fetch never puts back an older calendar over a newer one', async () => {
    const { secret, editKey, id } = await publish();
    // The device fetches for the first time; what that fetch writes is still on its way…
    expect((await call(`/w/${secret}.png?size=1179x2556`)).status).toBe(200);
    expect(pending).toHaveLength(1);
    // …when the app stores a newer calendar.
    const newer = await seal(secret, { ...ALEX, events: [] });
    expect((await call(`/w/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${editKey}` }, body: body(newer) })).status).toBe(204);
    await settle();
    expect(store.records.get(id)).toMatchObject({ blob: newer, fetched: dayOf(NOW) });
  });

  it('a fetch never brings back a wallpaper that was removed', async () => {
    const { secret, editKey, id } = await publish();
    expect((await call(`/w/${secret}.png?size=1179x2556`)).status).toBe(200);
    expect((await call(`/w/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${editKey}` } })).status).toBe(204);
    await settle();
    expect(store.records.size).toBe(0);
    expect((await call(`/w/${secret}.png?size=1179x2556`)).status).toBe(404);
  });

  it('only one of two people storing under the same new name gets it', async () => {
    const id = await recordIdOf(newSecret());
    const keys = [newEditKey(), newEditKey(), newEditKey(), newEditKey()];
    const statuses = await Promise.all(keys.map((key, i) =>
      call(`/w/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${key}` }, body: body(new Uint8Array(100).fill(i + 1)) }).then(r => r.status)
    ));
    expect(statuses.filter(status => status === 204)).toHaveLength(1);
    expect(statuses.filter(status => status === 403)).toHaveLength(3);
    const winner = keys[statuses.indexOf(204)];
    expect(store.records.get(id)).toMatchObject({ edit: await editHashOf(winner), blob: new Uint8Array(100).fill(statuses.indexOf(204) + 1) });
  });

  it('a removal that says it worked has removed it', async () => {
    const { editKey, id } = await publish();
    const remove = () => call(`/w/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${editKey}` } }).then(r => r.status);
    const put = () => call(`/w/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${editKey}` }, body: body(new Uint8Array(100)) }).then(r => r.status);
    expect(await Promise.all([remove(), remove(), remove()])).toEqual([204, 204, 204]);
    expect(store.records.size).toBe(0);
    // Stored and removed in turn, the last one to arrive wins, whichever it is.
    expect(await put()).toBe(204);
    expect(await remove()).toBe(204);
    expect(store.records.size).toBe(0);
  });
});

describe('how much the server takes in', () => {
  const put = (id: string, key: string, bytes: number, now = NOW) =>
    call(`/w/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${key}` }, body: body(new Uint8Array(bytes)) }, now);

  it('stops taking new wallpapers for the day once a megabyte of them has arrived, and starts again the next', async () => {
    const key = newEditKey();
    const full = Math.floor(DAILY_INTAKE_BYTES / MAX_BLOB_BYTES);
    const ids: string[] = [];
    for (let n = 0; n < full; n++) {
      ids.push(await recordIdOf(newSecret()));
      expect((await put(ids[n], key, MAX_BLOB_BYTES)).status, `wallpaper ${n}`).toBe(204);
    }
    const refused = await put(await recordIdOf(newSecret()), key, MAX_BLOB_BYTES);
    expect(refused.status).toBe(503);
    expect(refused.headers.get('retry-after')).toBe('3600');
    expect(store.records.size).toBe(full);

    // What is already there can still be sent again, changed, and removed.
    expect((await put(ids[0], key, MAX_BLOB_BYTES)).status).toBe(204);
    expect((await put(ids[0], key, 500)).status).toBe(204);
    expect((await call(`/w/${ids[1]}`, { method: 'DELETE', headers: { authorization: `Bearer ${key}` } })).status).toBe(204);
    // And every picture is still drawn.
    const { secret } = await publish(ALEX, later(-1));
    expect((await call(`/w/${secret}.png?size=1179x2556`)).status).toBe(200);

    expect((await put(await recordIdOf(newSecret()), key, MAX_BLOB_BYTES, later(1))).status).toBe(204);
  });

  it('counts a small wallpaper as a kilobyte, so rows cannot be piled up for free', async () => {
    const key = newEditKey();
    let stored = 0;
    for (;;) {
      const status = (await put(await recordIdOf(newSecret()), key, 40)).status;
      if (status !== 204) {
        expect(status).toBe(503);
        break;
      }
      stored++;
      if (stored > 2000) break;
    }
    expect(stored).toBe(1024);
  });

  it('counts only what a wallpaper grows by', async () => {
    const key = newEditKey();
    const id = await recordIdOf(newSecret());
    const taken = () => (store.sqlite.prepare('SELECT bytes FROM intake WHERE day = ?').get(dayOf(NOW)) as { bytes: number } | undefined)?.bytes ?? 0;
    await put(id, key, 3000);
    expect(taken()).toBe(3000);
    await put(id, key, 3000);
    await put(id, key, 100);
    expect(taken()).toBe(3000);
    await put(id, key, 5100);
    expect(taken()).toBe(8000);
    // Someone else's key is turned away before anything is counted.
    expect((await put(id, newEditKey(), MAX_BLOB_BYTES)).status).toBe(403);
    expect(taken()).toBe(8000);

    // Yesterday's count is cleared away with everything else that is out of date.
    await sweep(store, later(1));
    expect(taken()).toBe(0);
  });
});

describe('storing and removing', () => {
  it('stores only ciphertext, under a name that is not the secret, with only a hash of the edit key', async () => {
    const { secret, editKey, id } = await publish();
    expect([...store.records.keys()]).toEqual([id]);
    const record = store.records.get(id)!;
    const stored = Buffer.from(record.blob).toString('latin1');
    for (const clear of ['1990-03-12', '2018-01-08', '#c05a2e', secret, editKey]) expect(stored).not.toContain(clear);
    expect(record.edit).not.toContain(editKey);
    expect(record.edit).toBe(await editHashOf(editKey));
    expect(id).not.toContain(secret);
  });

  it('lets the holder of the edit key replace it, and nobody else', async () => {
    const { secret, editKey, id } = await publish();
    const newer = await seal(secret, { ...ALEX, events: [] });

    for (const authorization of [`Bearer ${newEditKey()}`, `Bearer ${secret}`, `Bearer ${id}`, 'Bearer ', `Basic ${editKey}`, editKey]) {
      const response = await call(`/w/${id}`, { method: 'PUT', headers: { authorization }, body: body(newer) });
      expect([401, 403], authorization).toContain(response.status);
    }
    expect((await call(`/w/${id}`, { method: 'PUT', body: body(newer) })).status).toBe(401);
    const untouched = new Uint8Array(store.records.get(id)!.blob);

    expect((await call(`/w/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${editKey}` }, body: body(newer) })).status).toBe(204);
    expect(new Uint8Array(store.records.get(id)!.blob)).not.toEqual(untouched);
    expect(new Uint8Array(store.records.get(id)!.blob)).toEqual(newer);
  });

  it('lets the holder of the edit key delete it, and nobody else', async () => {
    const { secret, editKey, id } = await publish();
    expect((await call(`/w/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${newEditKey()}` } })).status).toBe(403);
    expect((await call(`/w/${id}`, { method: 'DELETE' })).status).toBe(401);
    expect(store.records.has(id)).toBe(true);

    expect((await call(`/w/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${editKey}` } })).status).toBe(204);
    expect(store.records.has(id)).toBe(false);
    expect((await call(`/w/${secret}.png?size=1179x2556`)).status).toBe(404);
    // Deleting again is not an error: the app retries deletes it is not sure arrived.
    expect((await call(`/w/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${editKey}` } })).status).toBe(204);
  });

  it('cannot be used by someone who only has the picture address', async () => {
    const { secret, id } = await publish();
    // The address gives the record id, but not the edit key.
    expect(await recordIdOf(secret)).toBe(id);
    expect((await call(`/w/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${secret}` } })).status).toBe(401);
    expect((await call(`/w/${secret}.png?size=1179x2556`, { method: 'DELETE' })).status).toBe(405);
    expect(store.records.has(id)).toBe(true);
  });

  it('refuses bodies that are too large or too small, without storing them', async () => {
    const id = await recordIdOf(newSecret());
    const headers = { authorization: `Bearer ${newEditKey()}` };
    expect((await call(`/w/${id}`, { method: 'PUT', headers, body: body(new Uint8Array(MAX_BLOB_BYTES + 1)) })).status).toBe(413);
    expect((await call(`/w/${id}`, { method: 'PUT', headers, body: body(new Uint8Array(28)) })).status).toBe(400);
    expect((await call(`/w/${id}`, { method: 'PUT', headers })).status).toBe(400);
    expect((await call(`/w/${id}`, { method: 'PUT', headers, body: body(new Uint8Array(MAX_BLOB_BYTES)) })).status).toBe(204);

    // A body that lies about its length is still cut off.
    const other = await recordIdOf(newSecret());
    const stream = new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(16 * 1024)); },
    });
    const response = await handle(
      new Request(`${ORIGIN}/w/${other}`, { method: 'PUT', headers: { ...headers, 'content-length': '10' }, body: stream, duplex: 'half' } as RequestInit),
      env, context, NOW
    );
    expect(response.status).toBe(413);
    expect(store.records.has(other)).toBe(false);
  });

  it('only takes PUT and DELETE on a record, and only well-formed record names', async () => {
    const { id } = await publish();
    expect((await call(`/w/${id}`)).status).toBe(405);
    expect((await call(`/w/${id}`, { method: 'POST' })).status).toBe(405);
    expect((await call(`/w/${id.slice(1)}`, { method: 'PUT', headers: { authorization: `Bearer ${newEditKey()}` }, body: body(new Uint8Array(100)) })).status).toBe(404);
    expect((await call(`/w/${id}/x`, { method: 'PUT', headers: { authorization: `Bearer ${newEditKey()}` }, body: body(new Uint8Array(100)) })).status).toBe(404);
    expect(store.records.size).toBe(1);
  });
});

describe('rate limits', () => {
  it('slows one address down without touching another', async () => {
    const { secret } = await publish();
    env.READS = new MemoryLimiter(3);
    env.WRITES = new MemoryLimiter(1);
    const path = `/w/${secret}.png?size=640x1136`;
    for (let n = 0; n < 3; n++) expect((await call(path)).status).toBe(200);
    const refused = await call(path);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('60');
    expect((await call(path, { ip: '198.51.100.9' })).status).toBe(200);

    const put = async () => (await call(`/w/${await recordIdOf(newSecret())}`, { method: 'PUT', headers: { authorization: `Bearer ${newEditKey()}` }, body: body(new Uint8Array(100)) })).status;
    expect(await put()).toBe(204);
    expect(await put()).toBe(429);
    expect(store.records.size).toBe(2);
  });

  it('counts an IPv6 customer by their network, since every address in it is theirs', async () => {
    const of = (ip: string) => clientOf(new Request(ORIGIN, { headers: { 'cf-connecting-ip': ip } }));
    expect(of('203.0.113.7')).toBe('203.0.113.7');
    expect(of('2001:db8:12:3400:1:2:3:4')).toBe('2001:db8:12:3400::/64');
    expect(of('2001:db8:12:3400:ffff:ffff:ffff:ffff')).toBe('2001:db8:12:3400::/64');
    expect(of('2001:0DB8:0012:3400::1')).toBe('2001:db8:12:3400::/64');
    expect(of('2001:db8:12:3401::1')).toBe('2001:db8:12:3401::/64');
    expect(of('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(of('2001:db8:0:0:0:0:0:1')).toBe('2001:db8:0:0::/64');
    expect(of('::1')).toBe('0:0:0:0::/64');
    expect(of('::ffff:203.0.113.7')).toBe('0:0:0:0::/64');
    expect(of('2001:db8:1:2:3:4:203.0.113.7')).toBe('2001:db8:1:2::/64');
    expect(clientOf(new Request(ORIGIN))).toBe('unknown');

    const { secret } = await publish();
    env.READS = new MemoryLimiter(2);
    const path = `/w/${secret}.png?size=640x1136`;
    expect((await call(path, { ip: '2001:db8:12:3400::1' })).status).toBe(200);
    expect((await call(path, { ip: '2001:db8:12:3400::2' })).status).toBe(200);
    expect((await call(path, { ip: '2001:db8:12:3400:9999::3' })).status).toBe(429);
    expect((await call(path, { ip: '2001:db8:12:3401::1' })).status).toBe(200);
  });

  it('does not count a request it was never going to serve', async () => {
    env.READS = new MemoryLimiter(1);
    const { secret } = await publish();
    for (let n = 0; n < 5; n++) expect((await call(`/w/${secret}.png`)).status).toBe(400);
    expect((await call(`/w/${secret}.png?size=640x1136`)).status).toBe(200);
  });
});
