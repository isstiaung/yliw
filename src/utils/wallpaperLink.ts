import { LinkKeys, newEditKey, newSecret, readLinkKeys, recordIdOf, seal } from '@/wallpaper/codec';
import { packWallpaperData, WallpaperData } from '@/wallpaper/data';
import { optionsQuery, WallpaperOptions } from '@/wallpaper/options';

/**
 * This browser's live wallpaper, if it has one: the secret that is the
 * address, the edit key that proves the address is ours, and what the server
 * was last sent. See wallpaper/codec.ts for what each one can do.
 *
 * It is the one thing in the app that talks to a server, and only after the
 * user asks for an address. Nothing here runs for anyone who has not.
 */

const KEY = 'yliw-wallpaper';

export interface WallpaperLink extends LinkKeys {
  /** The packed data the server holds, or null if it has not arrived yet. */
  sent: string | null;
  /** When it was last sent, as an ISO instant. */
  sentOn: string | null;
}

export interface WallpaperState {
  link: WallpaperLink | null;
  /** Wallpapers to delete from the server, kept until it has confirmed each one. */
  removals: LinkKeys[];
}

const EMPTY: WallpaperState = { link: null, removals: [] };

function read(): WallpaperState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { link?: unknown; removals?: unknown } | null;
    if (!raw) return EMPTY;
    const keys = readLinkKeys(raw.link);
    const stored = (raw.link ?? {}) as Partial<WallpaperLink>;
    const removals = Array.isArray(raw.removals)
      ? raw.removals.map(readLinkKeys).filter((keys): keys is LinkKeys => keys !== null)
      : [];
    return {
      link: keys && {
        ...keys,
        sent: typeof stored.sent === 'string' ? stored.sent : null,
        sentOn: typeof stored.sentOn === 'string' ? stored.sentOn : null,
      },
      removals,
    };
  } catch {
    return EMPTY;
  }
}

/* ---- external store -------------------------------------------------------
   Like the theme, this lives in localStorage and is read with
   useSyncExternalStore: two components and any other tab all see one value. */

let cached: WallpaperState | null = null;
const listeners = new Set<() => void>();

function announce(): void {
  for (const listener of listeners) listener();
}

/** Returns whether the browser kept it: a full or blocked storage keeps nothing. */
function write(next: WallpaperState): boolean {
  cached = next;
  let kept = true;
  try {
    if (!next.link && next.removals.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(next));
  } catch (error) {
    console.error('Failed to save the wallpaper address:', error);
    kept = false;
  }
  announce();
  return kept;
}

/** The browser would not store the address, so there is none. */
export class NotSavedError extends Error {
  constructor() {
    super('This browser would not save the wallpaper address.');
    this.name = 'NotSavedError';
  }
}

/**
 * Take on a new address, or none at all. Keys that live only in memory would
 * be gone at the next reload, leaving a copy on the server that nothing knows
 * how to change or delete.
 */
function keep(before: WallpaperState, next: WallpaperState): boolean {
  if (write(next)) return true;
  cached = before;
  announce();
  return false;
}

export function subscribeWallpaper(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== KEY) return;
    cached = null;
    onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function getWallpaperState(): WallpaperState {
  if (!cached) cached = read();
  return cached;
}

export const getWallpaperServerState = (): WallpaperState => EMPTY;

/* ---- sending --------------------------------------------------------------- */

/** `refused`: the server has a copy under this address that our edit key does not open. Trying again will not help. */
export type SendStatus = 'idle' | 'sending' | 'failed' | 'refused';
let status: SendStatus = 'idle';
const statusListeners = new Set<() => void>();

function setStatus(next: SendStatus): void {
  if (status === next) return;
  status = next;
  for (const listener of statusListeners) listener();
}

export function subscribeSendStatus(onChange: () => void): () => void {
  statusListeners.add(onChange);
  return () => {
    statusListeners.delete(onChange);
  };
}

export const getSendStatus = (): SendStatus => status;
export const getServerSendStatus = (): SendStatus => 'idle';

/**
 * How long a copy on the server may go without being sent again. The server
 * keeps one that no device has fetched yet for 60 days, so this has to be
 * comfortably less.
 */
export const RESEND_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

export function needsSending(link: WallpaperLink, packed: string, now: number = Date.now()): boolean {
  if (link.sent !== packed || !link.sentOn) return true;
  const sentAt = Date.parse(link.sentOn);
  return Number.isNaN(sentAt) || now - sentAt > RESEND_AFTER_MS;
}

let sending: Promise<unknown> = Promise.resolve();

/**
 * Encrypt the calendar's dates and colours and store them under this
 * browser's address. Throws if the server did not take it.
 *
 * One at a time, in the order asked: two uploads side by side can arrive in
 * either order, and the server keeps whichever lands last.
 */
export function sendWallpaper(data: WallpaperData): Promise<void> {
  const turn = sending.then(() => sendNow(data));
  sending = turn.catch(() => {});
  return turn;
}

async function sendNow(data: WallpaperData): Promise<void> {
  const link = getWallpaperState().link;
  if (!link) return;
  const packed = packWallpaperData(data);
  // The upload ahead of this one in the queue may have been the same calendar.
  if (!needsSending(link, packed)) return;
  setStatus('sending');
  try {
    const response = await fetch(`/w/${await recordIdOf(link.secret)}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${link.editKey}`, 'content-type': 'application/octet-stream' },
      body: (await seal(link.secret, data)) as BodyInit,
    });
    if (!response.ok) {
      setStatus(response.status === 403 ? 'refused' : 'failed');
      throw new Error(`The server answered ${response.status}.`);
    }
    const current = getWallpaperState();
    if (current.link?.secret === link.secret) {
      write({ ...current, link: { ...current.link, sent: packed, sentOn: new Date().toISOString() } });
    }
    setStatus('idle');
  } catch (error) {
    if (getSendStatus() === 'sending') setStatus('failed');
    throw error;
  } finally {
    // Delete, or another tab, may have ended this address while the upload
    // was on its way. If the upload reached the server after the delete did,
    // the copy is back, and nothing would ever remove it: delete it again.
    // This holds even when the upload seemed to fail, since the server may
    // have taken it and only the answer was lost.
    const current = getWallpaperState();
    if (current.link?.secret !== link.secret) {
      if (!current.removals.some(removal => removal.secret === link.secret)) {
        write({ ...current, removals: [...current.removals, { secret: link.secret, editKey: link.editKey }] });
      }
      if (getSendStatus() !== 'sending') setStatus('idle');
      await flushRemovals();
    }
  }
}

/** Ask the server to delete every record waiting to go. One it cannot reach stays on the list. */
export async function flushRemovals(): Promise<void> {
  for (const removal of getWallpaperState().removals) {
    try {
      const response = await fetch(`/w/${await recordIdOf(removal.secret)}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${removal.editKey}` },
        keepalive: true,
      });
      // Gone, or never ours to delete: either way there is nothing left to do.
      // Anything else (too many requests, a server fault) is tried again later.
      if (!response.ok && response.status !== 403 && response.status !== 404) continue;
    } catch {
      continue;
    }
    const current = getWallpaperState();
    write({ ...current, removals: current.removals.filter(r => r.secret !== removal.secret) });
  }
}

/** Start a live wallpaper: new keys, nothing sent yet. */
export function createLink(): WallpaperLink {
  const before = getWallpaperState();
  const link: WallpaperLink = { secret: newSecret(), editKey: newEditKey(), sent: null, sentOn: null };
  if (!keep(before, { ...before, link })) throw new NotSavedError();
  return link;
}

/** Asked before a backup's wallpaper address is taken up: from then on this browser uploads to it. */
export const ADOPT_QUESTION =
  'This backup includes a live wallpaper address. Keep that wallpaper up to date from this browser? ' +
  'The dates and colours of your calendar will be sent to the server, as they were before. ' +
  'Choose Cancel if the file came from someone else: they would see your calendar at that address.';

/** Take over an address from a backup file, on a browser that has none. */
export function adoptLink(keys: LinkKeys | null | undefined): boolean {
  const current = getWallpaperState();
  if (!keys || current.link) return false;
  return keep(current, {
    link: { ...keys, sent: null, sentOn: null },
    // If this very address was deleted here and the server has not heard yet, it is wanted again.
    removals: current.removals.filter(removal => removal.secret !== keys.secret),
  });
}

/**
 * Stop the live wallpaper and delete the server's copy. The address stops
 * working here at once; the delete is retried until the server confirms it.
 */
export async function removeLink(): Promise<void> {
  const current = getWallpaperState();
  if (!current.link) return;
  const { secret, editKey } = current.link;
  // In one step, and before anything is awaited: closing the page right now
  // must not leave a copy on the server that nothing remembers to delete.
  write({ link: null, removals: [...current.removals, { secret, editKey }] });
  setStatus('idle');
  await flushRemovals();
}

/** A new address, for when the old one has got out. The old one is deleted. */
export async function replaceLink(): Promise<WallpaperLink> {
  await removeLink();
  return createLink();
}

/** The address a device fetches its picture from. */
export function wallpaperAddress(origin: string, secret: string, options: WallpaperOptions, timeZone: string): string {
  return `${origin}/w/${secret}.png?${optionsQuery(options, timeZone)}`;
}
