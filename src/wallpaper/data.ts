/**
 * What a wallpaper is drawn from, and nothing more.
 *
 * This is the only part of a calendar that ever leaves the browser, and only
 * for someone who turns the live wallpaper on. It holds dates and colours. It
 * has no name, no titles, no quote, no notes, no icons and no categories: a
 * picture of squares needs none of them.
 */
import { formatDateForInput, MAX_END_AGE } from '../utils/dateCalculations';
import { readDay } from './days';
import { MAX_EVENTS } from '../utils/limits';

export interface WallpaperColours {
  paper: string;
  future: string;
  past: string;
  current: string;
}

export interface WallpaperEvent {
  start: string;
  /** Ignored for an ongoing milestone, which always ends today. */
  end: string;
  colour: string;
  ongoing: boolean;
}

export interface WallpaperData {
  /** `YYYY-MM-DD`, as everywhere else. */
  birthDate: string;
  endAge: number;
  colours: WallpaperColours;
  /** In the order they were added, which settles ties between equal milestones. */
  events: WallpaperEvent[];
}

export const DEFAULT_COLOURS: WallpaperColours = { paper: '#f7f0e1', future: '#eadfc6', past: '#2c2317', current: '#b5501d' };

/** `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` as `#rrggbb`; anything else is not a colour here. */
export function toHex6(colour: unknown): string | null {
  if (typeof colour !== 'string') return null;
  const match = /^#([0-9a-f]{3,8})$/i.exec(colour.trim());
  if (!match) return null;
  const digits = match[1].toLowerCase();
  if (digits.length === 3 || digits.length === 4) return `#${digits[0]}${digits[0]}${digits[1]}${digits[1]}${digits[2]}${digits[2]}`;
  if (digits.length === 6 || digits.length === 8) return `#${digits.slice(0, 6)}`;
  return null;
}

interface CalendarLike {
  birthDate: Date;
  endAge: number;
  events: Array<{ startDate: Date; endDate: Date; color: string; ongoing?: boolean }>;
}

/** Cut a calendar down to what the picture needs. */
export function wallpaperDataFrom(calendar: CalendarLike, colours: Partial<Record<keyof WallpaperColours, string>>): WallpaperData {
  const colour = (name: keyof WallpaperColours) => toHex6(colours[name]) ?? DEFAULT_COLOURS[name];
  return {
    birthDate: formatDateForInput(calendar.birthDate),
    endAge: calendar.endAge,
    colours: { paper: colour('paper'), future: colour('future'), past: colour('past'), current: colour('current') },
    events: calendar.events.slice(0, MAX_EVENTS).map(event => {
      const start = formatDateForInput(event.startDate);
      return {
        start,
        // An ongoing milestone's stored end is only today's date: leaving it
        // out keeps the data the same from one day to the next.
        end: event.ongoing ? start : formatDateForInput(event.endDate),
        colour: toHex6(event.color) ?? '#b4471f',
        ongoing: event.ongoing === true,
      };
    }),
  };
}

type Packed = { v: 1; b: string; a: number; p: string[]; e: Array<[string, string, string, 0 | 1]> };

/** Compact, and in a fixed order, so the same calendar always gives the same text. */
export function packWallpaperData(data: WallpaperData): string {
  const packed: Packed = {
    v: 1,
    b: data.birthDate,
    a: data.endAge,
    p: [data.colours.paper, data.colours.future, data.colours.past, data.colours.current],
    e: data.events.map(event => [event.start, event.end, event.colour, event.ongoing ? 1 : 0]),
  };
  return JSON.stringify(packed);
}

const HEX6 = /^#[0-9a-f]{6}$/;

/**
 * Read packed data. Whoever holds an edit key can store anything, so nothing
 * is trusted and nothing is repaired: one wrong field and there is no picture.
 */
export function unpackWallpaperData(text: string): WallpaperData | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { v, b, a, p, e } = raw as Partial<Record<keyof Packed, unknown>>;

  if (v !== 1) return null;
  if (typeof b !== 'string' || !readDay(b)) return null;
  if (typeof a !== 'number' || !Number.isInteger(a) || a < 1 || a > MAX_END_AGE) return null;
  if (!Array.isArray(p) || p.length !== 4 || !p.every(colour => typeof colour === 'string' && HEX6.test(colour))) return null;
  if (!Array.isArray(e) || e.length > MAX_EVENTS) return null;

  const events: WallpaperEvent[] = [];
  for (const item of e) {
    if (!Array.isArray(item) || item.length !== 4) return null;
    const [start, end, colour, ongoing] = item as unknown[];
    if (typeof start !== 'string' || typeof end !== 'string' || typeof colour !== 'string') return null;
    // Both are YYYY-MM-DD, so the later date is also the later text.
    if (!readDay(start) || !readDay(end) || end < start || !HEX6.test(colour) || (ongoing !== 0 && ongoing !== 1)) return null;
    events.push({ start, end, colour, ongoing: ongoing === 1 });
  }

  const [paper, future, past, current] = p as string[];
  return { birthDate: b, endAge: a, colours: { paper, future, past, current }, events };
}
