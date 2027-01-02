import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newEditKey, newSecret, recordIdOf, unseal } from '@/wallpaper/codec';
import { DEFAULT_COLOURS, packWallpaperData, WallpaperData } from '@/wallpaper/data';
import { fileURLToPath } from 'node:url';
import { localDatabase, LocalDatabase, schemaIn } from '../../worker/standIns';
import { handle } from '../../worker/wallpaper';

const DATA: WallpaperData = { birthDate: '1990-03-12', endAge: 90, colours: DEFAULT_COLOURS, events: [] };

/** The module keeps its state in memory as well as in storage, so each test gets a fresh copy of it. */
async function load() {
  vi.resetModules();
  return import('./wallpaperLink');
}

let storage: Map<string, string>;
const SCHEMA = schemaIn(fileURLToPath(new URL('../../migrations', import.meta.url)));
let server: LocalDatabase;
let online: boolean;
let requests: Array<{ method: string; path: string }>;

beforeEach(() => {
  storage = new Map();
  server = localDatabase(SCHEMA);
  online = true;
  requests = [];
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
  // The real Worker, in memory: what the browser sends is what the server takes.
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    requests.push({ method: init.method ?? 'GET', path });
    if (!online) throw new TypeError('Failed to fetch');
    const rest = { ...init };
    delete rest.keepalive; // Node's Request has no use for it
    return handle(
      new Request(`https://yliw.example${path}`, rest),
      { ASSETS: { fetch: async () => new Response('site') }, DB: server },
      { waitUntil: () => {} }
    );
  });
});

afterEach(() => vi.unstubAllGlobals());

const saved = () => JSON.parse(storage.get('yliw-wallpaper') ?? 'null');

describe('a wallpaper address', () => {
  it('does not exist, and nothing is sent, until it is asked for', async () => {
    const link = await load();
    expect(link.getWallpaperState()).toEqual({ link: null, removals: [] });
    await link.sendWallpaper(DATA);
    await link.flushRemovals();
    expect(requests).toEqual([]);
    expect(storage.size).toBe(0);
  });

  it('stores an encrypted copy the secret can open, and remembers what it sent', async () => {
    const link = await load();
    const { secret } = link.createLink();
    expect(link.getWallpaperState().link).toMatchObject({ sent: null, sentOn: null });
    await link.sendWallpaper(DATA);

    const record = server.records.get(await recordIdOf(secret))!;
    expect(await unseal(secret, record.blob)).toEqual(DATA);
    expect(link.getWallpaperState().link?.sent).toBe(packWallpaperData(DATA));
    expect(saved().link.sent).toBe(packWallpaperData(DATA));
    expect(link.getSendStatus()).toBe('idle');
  });

  it('says when the server could not be reached, and does not pretend it was sent', async () => {
    const link = await load();
    link.createLink();
    online = false;
    await expect(link.sendWallpaper(DATA)).rejects.toThrow();
    expect(link.getSendStatus()).toBe('failed');
    expect(link.getWallpaperState().link?.sent).toBeNull();

    online = true;
    await link.sendWallpaper(DATA);
    expect(link.getSendStatus()).toBe('idle');
    expect(server.records.size).toBe(1);
  });

  it('knows when the server needs a new copy', async () => {
    const link = await load();
    const packed = packWallpaperData(DATA);
    const now = Date.parse('2027-01-02T00:00:00Z');
    const base = { secret: newSecret(), editKey: newEditKey() };
    expect(link.needsSending({ ...base, sent: null, sentOn: null }, packed, now)).toBe(true);
    expect(link.needsSending({ ...base, sent: packed, sentOn: '2027-01-01T00:00:00Z' }, packed, now)).toBe(false);
    expect(link.needsSending({ ...base, sent: 'older', sentOn: '2027-01-01T00:00:00Z' }, packed, now)).toBe(true);
    // The server drops a copy nobody renews, so an unchanged calendar is still sent again after a month.
    expect(link.needsSending({ ...base, sent: packed, sentOn: '2026-11-30T00:00:00Z' }, packed, now)).toBe(true);
    expect(link.needsSending({ ...base, sent: packed, sentOn: 'garbage' }, packed, now)).toBe(true);
  });

  it('deletes the server copy when it is removed', async () => {
    const link = await load();
    link.createLink();
    await link.sendWallpaper(DATA);
    expect(server.records.size).toBe(1);
    await link.removeLink();
    expect(server.records.size).toBe(0);
    expect(link.getWallpaperState()).toEqual({ link: null, removals: [] });
    expect(storage.has('yliw-wallpaper')).toBe(false);
  });

  it('remembers a delete the server never received, and makes it later', async () => {
    const link = await load();
    const { secret } = link.createLink();
    await link.sendWallpaper(DATA);
    online = false;
    await link.removeLink();
    expect(link.getWallpaperState().link).toBeNull(); // gone from this browser at once
    expect(saved().removals).toHaveLength(1);
    expect(server.records.size).toBe(1);

    // A later visit: a fresh copy of the module, reading what was stored.
    const later = await load();
    online = true;
    await later.flushRemovals();
    expect(server.records.has(await recordIdOf(secret))).toBe(false);
    expect(later.getWallpaperState().removals).toEqual([]);
  });

  it('records the delete before anything is awaited', async () => {
    const link = await load();
    link.createLink();
    await link.sendWallpaper(DATA);
    void link.removeLink(); // not awaited: as if the page closed right here
    expect(saved()).toMatchObject({ link: null, removals: [{}] });
  });

  it('gives a new address and deletes the old one', async () => {
    const link = await load();
    const old = link.createLink();
    await link.sendWallpaper(DATA);
    const next = await link.replaceLink();
    await link.sendWallpaper(DATA);
    expect(next.secret).not.toBe(old.secret);
    expect(next.editKey).not.toBe(old.editKey);
    expect([...server.records.keys()]).toEqual([await recordIdOf(next.secret)]);
  });

  it('takes an address from a backup only where there is none', async () => {
    const link = await load();
    const keys = { secret: newSecret(), editKey: newEditKey() };
    expect(link.adoptLink(null)).toBe(false);
    expect(link.adoptLink(keys)).toBe(true);
    expect(link.getWallpaperState().link).toEqual({ ...keys, sent: null, sentOn: null });
    expect(link.adoptLink({ secret: newSecret(), editKey: newEditKey() })).toBe(false);
    expect(link.getWallpaperState().link?.secret).toBe(keys.secret);
  });

  it('never leaves a copy behind when Delete overtakes an upload', async () => {
    const link = await load();
    const { secret } = link.createLink();
    // The upload is on its way when the address is deleted, and reaches the server second.
    const real = globalThis.fetch;
    let release!: () => void;
    const held = new Promise<void>(resolve => (release = resolve));
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      if (init.method === 'PUT') await held;
      return real(path, init);
    });
    const upload = link.sendWallpaper(DATA);
    await link.removeLink();
    expect(server.records.size).toBe(0);
    release();
    await upload;
    await vi.waitFor(() => expect(link.getWallpaperState().removals).toEqual([]));

    expect(server.records.has(await recordIdOf(secret))).toBe(false);
    expect(link.getWallpaperState()).toEqual({ link: null, removals: [] });
  });

  it('sends one upload at a time, so the newest is the one the server keeps', async () => {
    const link = await load();
    const { secret } = link.createLink();
    const older = { ...DATA, endAge: 80 };
    const real = globalThis.fetch;
    let inFlight = 0;
    let most = 0;
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      most = Math.max(most, ++inFlight);
      // The first upload is the slow one: sent side by side it would land last and win.
      await new Promise(resolve => setTimeout(resolve, inFlight === 1 && most === 1 ? 30 : 0));
      try {
        return await real(path, init);
      } finally {
        inFlight--;
      }
    });
    await Promise.all([link.sendWallpaper(older), link.sendWallpaper(DATA)]);

    expect(most).toBe(1);
    const record = server.records.get(await recordIdOf(secret))!;
    expect(await unseal(secret, record.blob)).toEqual(DATA);
    expect(link.getWallpaperState().link?.sent).toBe(packWallpaperData(DATA));
  });

  it('does not send again what the server already has', async () => {
    const link = await load();
    link.createLink();
    await Promise.all([link.sendWallpaper(DATA), link.sendWallpaper(DATA)]);
    await link.sendWallpaper(DATA);
    expect(requests.map(r => r.method)).toEqual(['PUT']);
  });

  it('says so when the server refuses the key, which no retry will fix', async () => {
    const link = await load();
    const secret = newSecret();
    // Someone else holds this address: the file's edit key is not the one it was made with.
    await handle(
      new Request(`https://yliw.example/w/${await recordIdOf(secret)}`, {
        method: 'PUT', headers: { authorization: `Bearer ${newEditKey()}` }, body: new Uint8Array(64) as BodyInit,
      }),
      { ASSETS: { fetch: async () => new Response('site') }, DB: server },
      { waitUntil: () => {} }
    );
    link.adoptLink({ secret, editKey: newEditKey() });
    await expect(link.sendWallpaper(DATA)).rejects.toThrow('403');
    expect(link.getSendStatus()).toBe('refused');
    expect(link.getWallpaperState().link?.sent).toBeNull();
  });

  it('makes no address the browser cannot keep', async () => {
    const link = await load();
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      removeItem: () => {},
    });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => link.createLink()).toThrow(link.NotSavedError);
    expect(link.adoptLink({ secret: newSecret(), editKey: newEditKey() })).toBe(false);
    quiet.mockRestore();

    // Nothing to upload, so nothing on the server that a reload would forget how to delete.
    expect(link.getWallpaperState().link).toBeNull();
    await link.sendWallpaper(DATA);
    expect(requests).toEqual([]);
  });

  it('does not delete an address that a backup has just brought back', async () => {
    const link = await load();
    const keys = link.createLink();
    await link.sendWallpaper(DATA);
    online = false;
    await link.removeLink(); // the delete is still waiting
    expect(link.getWallpaperState().removals).toHaveLength(1);

    expect(link.adoptLink({ secret: keys.secret, editKey: keys.editKey })).toBe(true);
    expect(link.getWallpaperState().removals).toEqual([]);
    online = true;
    await link.flushRemovals();
    await link.sendWallpaper(DATA);
    expect(server.records.has(await recordIdOf(keys.secret))).toBe(true);
  });

  it('ignores stored keys that are not keys', async () => {
    storage.set('yliw-wallpaper', JSON.stringify({ link: { secret: '../../etc', editKey: 'x' }, removals: [{ secret: 1 }, null, 'x'] }));
    expect((await load()).getWallpaperState()).toEqual({ link: null, removals: [] });
    storage.set('yliw-wallpaper', 'not json');
    expect((await load()).getWallpaperState()).toEqual({ link: null, removals: [] });
  });

  it('builds the address a device fetches', async () => {
    const link = await load();
    expect(
      link.wallpaperAddress('https://yliw.example', 'S'.repeat(32), { width: 1179, height: 2556, target: 'lock', at: 'center', zoom: 100 }, 'Asia/Kolkata')
    ).toBe(`https://yliw.example/w/${'S'.repeat(32)}.png?size=1179x2556&for=lock&at=center&zoom=100&tz=Asia/Kolkata`);
  });
});
