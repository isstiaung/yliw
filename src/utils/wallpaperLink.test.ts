import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newEditKey, newSecret, recordIdOf, unseal } from '@/wallpaper/codec';
import { DEFAULT_COLOURS, packWallpaperData, WallpaperData } from '@/wallpaper/data';
import { MemoryStore } from '../../worker/memoryStore';
import { handle } from '../../worker/wallpaper';

const DATA: WallpaperData = { birthDate: '1990-03-12', endAge: 90, colours: DEFAULT_COLOURS, events: [] };

/** The module keeps its state in memory as well as in storage, so each test gets a fresh copy of it. */
async function load() {
  vi.resetModules();
  return import('./wallpaperLink');
}

let storage: Map<string, string>;
let server: MemoryStore;
let online: boolean;
let requests: Array<{ method: string; path: string }>;

beforeEach(() => {
  storage = new Map();
  server = new MemoryStore();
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
      { ASSETS: { fetch: async () => new Response('site') }, WALLPAPERS: server },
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
    expect(await unseal(secret, new Uint8Array(record.value))).toEqual(DATA);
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
