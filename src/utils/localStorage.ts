import { UserData, LifeEvent } from '@/types';
import { parseCategory } from './categories';
import { FALLBACK_ICON } from './icons';
import { readNotes } from './notes';
import { MAX_EVENTS, MAX_NAME_LENGTH, MAX_QUOTE_LENGTH, MAX_TITLE_LENGTH } from './limits';
import { formatDateForInput, mapDateRangeToWeeks, MAX_END_AGE, parseStrictDate } from '@/utils/dateCalculations';
import { LinkKeys, readLinkKeys } from '@/wallpaper/codec';

const STORAGE_KEY = 'yliw-user-data';
/** The untouched original, kept when part of it could not be read. */
const DAMAGED_KEY = 'yliw-damaged-data';

/**
 * Dates are stored as calendar days, `YYYY-MM-DD`, not as instants. They used
 * to be `toISOString()`, which records local midnight as a UTC instant: read
 * back in a different timezone — after travelling, or importing an export on
 * another device — that instant falls on the previous or next day.
 */
interface SerializedEvent {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  ongoing?: boolean;
  category?: string;
  color: string;
  icon: string;
  startWeekNumber: number;
  endWeekNumber: number;
}

interface SerializedUserData {
  name: string;
  birthDate: string;
  endAge: number;
  quote: string;
  events: SerializedEvent[];
  notes?: Record<string, string>;
}

export function serializeUserData(userData: UserData): SerializedUserData {
  return {
    name: userData.name,
    birthDate: formatDateForInput(userData.birthDate),
    endAge: userData.endAge,
    quote: userData.quote,
    events: userData.events.map(event => ({
      ...event,
      startDate: formatDateForInput(event.startDate),
      endDate: formatDateForInput(event.endDate),
    })),
    ...(Object.keys(userData.notes).length > 0 ? { notes: userData.notes } : {}),
  };
}

/** The calendar exactly as stored, to tell whether another tab changed it. */
export function readStoredText(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Returns false if the browser refused, for example because storage is full. */
export function saveUserData(userData: UserData): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeUserData(userData)));
    return true;
  } catch (error) {
    console.error('Failed to save user data:', error);
    return false;
  }
}

/**
 * The saved calendar. One unreadable milestone is left out rather than taking
 * the whole calendar with it. Whenever anything is left out, the original text
 * is set aside first, because the next save would overwrite it.
 */
export function loadUserData(): UserData | null {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;

    const skipped: string[] = [];
    const userData = deserializeUserData(JSON.parse(stored), title => skipped.push(title));
    if (!userData || skipped.length > 0) keepDamagedData(stored);
    return userData;
  } catch (error) {
    console.error('Failed to load user data:', error);
    if (stored) keepDamagedData(stored);
    return null;
  }
}

function keepDamagedData(text: string): void {
  try {
    localStorage.setItem(DAMAGED_KEY, text);
  } catch (error) {
    console.error('Failed to keep the original data:', error);
  }
}

export interface DamagedData {
  /** The original text, exactly as it was stored. */
  text: string;
  /** Milestones that were left out. Empty if none of it could be read. */
  skipped: string[];
}

export function loadDamagedData(): DamagedData | null {
  try {
    const text = localStorage.getItem(DAMAGED_KEY);
    if (!text) return null;
    return { text, skipped: parseImport(text)?.skipped ?? [] };
  } catch {
    return null;
  }
}

export function discardDamagedData(): void {
  try {
    // A calendar that could not be read at all is still in its usual place, and
    // would be set aside again on the next load.
    const text = localStorage.getItem(DAMAGED_KEY);
    if (text !== null && localStorage.getItem(STORAGE_KEY) === text) localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(DAMAGED_KEY);
  } catch (error) {
    console.error('Failed to discard the original data:', error);
  }
}

export function clearUserData(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.error('Failed to clear user data:', error);
  }
  discardDamagedData();
}

/**
 * The backup file. With a live wallpaper it also carries the wallpaper's two
 * keys, so that the address still belongs to its owner on a new device or
 * after the browser is cleared. Only the file has them: they are not in the
 * stored calendar, and never in a share link.
 */
export function exportUserData(userData: UserData, wallpaper?: LinkKeys | null): string {
  const keys = wallpaper ? { wallpaper: { secret: wallpaper.secret, editKey: wallpaper.editKey } } : {};
  return JSON.stringify({ ...serializeUserData(userData), ...keys }, null, 2);
}

export interface ImportResult {
  userData: UserData;
  /** Titles of milestones that could not be read and were left out. */
  skipped: string[];
  /** The keys to a live wallpaper, if the file holds them. */
  wallpaper: LinkKeys | null;
}

/** Read an exported file. Saves nothing: the caller asks before replacing. */
export function parseImport(jsonString: string): ImportResult | null {
  try {
    const skipped: string[] = [];
    const parsed: unknown = JSON.parse(jsonString);
    const userData = deserializeUserData(parsed, title => skipped.push(title));
    return userData && { userData, skipped, wallpaper: readLinkKeys((parsed as { wallpaper?: unknown }).wallpaper) };
  } catch {
    return null;
  }
}

/**
 * Colours end up in style attributes and, via the SVG export, in raw markup,
 * so anything other than a hex colour is replaced. CSV import already
 * enforced this; JSON import and share links did not.
 */
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Ids go into exported files, so no line breaks or other control characters. */
const USABLE_ID = /^[^\u0000-\u001f\u007f\u0085\u2028\u2029]{1,100}$/;

const HALF_DAY_MS = 12 * 60 * 60 * 1000;

/**
 * A stored date as a local calendar day, or null if it is not a date.
 *
 * `YYYY-MM-DD` is the current format. Anything else is read as an instant,
 * which is what older versions wrote: local midnight, as UTC. In the timezone
 * that wrote it, it is still local midnight, so its local date is the day.
 * Elsewhere, the writer's midnight was somewhere between UTC−12 and UTC+12,
 * which always puts the instant within 12 hours before or after that day's UTC
 * midnight, so the UTC date half a day later is the day that was meant.
 */
function parseStoredDate(value: string): Date | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return parseStrictDate(value);
  // Nothing looser: Date would read "1990" or "5" as a day too.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;

  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  if (
    instant.getHours() === 0 &&
    instant.getMinutes() === 0 &&
    instant.getSeconds() === 0 &&
    instant.getMilliseconds() === 0
  ) {
    return instant;
  }
  const shifted = new Date(instant.getTime() + HALF_DAY_MS);
  return new Date(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
}

/**
 * Validate and revive parsed JSON into UserData. Imported files may be
 * hand-edited or from an older version, so nothing is trusted: dates are
 * checked, missing or repeated ids regenerated, text cut to the lengths the
 * forms allow, and week numbers recomputed from the dates rather than read
 * from the file.
 *
 * With `onSkip`, a milestone that cannot be read is reported and left out.
 * Without it, one bad milestone rejects everything, which is right for a share
 * link: there it means the link is damaged.
 */
export function deserializeUserData(data: unknown, onSkip?: (title: string) => void): UserData | null {
  if (typeof data !== 'object' || data === null) return null;
  const raw = data as Partial<SerializedUserData>;

  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
  if (typeof raw.birthDate !== 'string') return null;
  if (typeof raw.endAge !== 'number' || !Number.isInteger(raw.endAge) || raw.endAge < 1 || raw.endAge > MAX_END_AGE) return null;

  const birthDate = parseStoredDate(raw.birthDate);
  if (!birthDate) return null;

  const rawEvents = Array.isArray(raw.events) ? raw.events : [];
  const events: LifeEvent[] = [];
  // Edits and deletes find a milestone by id, so two sharing one would change together.
  const ids = new Set<string>();

  for (const [index, rawEvent] of rawEvents.entries()) {
    if (events.length >= MAX_EVENTS) {
      if (!onSkip) return null;
      onSkip(`${(rawEvents.length - index).toLocaleString()} more, past the limit of ${MAX_EVENTS.toLocaleString()}`);
      break;
    }
    const e = (typeof rawEvent === 'object' && rawEvent !== null ? rawEvent : {}) as Partial<SerializedEvent>;
    const startDate = typeof e.startDate === 'string' ? parseStoredDate(e.startDate) : null;
    const endDate = typeof e.endDate === 'string' ? parseStoredDate(e.endDate) : null;
    // A milestone that ends before it starts covers no week: it would be counted and never drawn.
    if (typeof e.title !== 'string' || !startDate || !endDate || endDate < startDate) {
      if (!onSkip) return null;
      onSkip(typeof e.title === 'string' && e.title ? e.title.slice(0, 80) : 'Untitled');
      continue;
    }

    const category = parseCategory(e.category);
    const weekRange = mapDateRangeToWeeks(birthDate, startDate, endDate);

    const id = typeof e.id === 'string' && USABLE_ID.test(e.id) && !ids.has(e.id) ? e.id : crypto.randomUUID();
    ids.add(id);

    events.push({
      id,
      title: e.title.slice(0, MAX_TITLE_LENGTH),
      startDate,
      endDate,
      ...(e.ongoing === true ? { ongoing: true } : {}),
      color: typeof e.color === 'string' && HEX_COLOR.test(e.color) ? e.color : '#b4471f',
      icon: typeof e.icon === 'string' ? e.icon : FALLBACK_ICON,
      ...(category ? { category } : {}),
      startWeekNumber: weekRange.startWeek,
      endWeekNumber: weekRange.endWeek,
    });
  }

  return {
    name: raw.name.slice(0, MAX_NAME_LENGTH),
    birthDate,
    endAge: raw.endAge,
    quote: typeof raw.quote === 'string' ? raw.quote.slice(0, MAX_QUOTE_LENGTH) : '',
    events,
    notes: readNotes(raw.notes),
  };
}
