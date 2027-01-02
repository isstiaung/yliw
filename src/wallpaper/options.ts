/**
 * The choices that go in a wallpaper address, after the `?`: which screen the
 * picture is for, where the chart sits on it, and whose midnight counts.
 * Changing one only means a new address on that device: nothing about them is
 * stored.
 */
import { parseLocalDate } from '../utils/dateCalculations';
import { MIN_SCALE, Target } from './layout';
import type { PictureRequest } from './picture';

/** The 5K display is the largest screen anyone is likely to own. */
export const MIN_SIDE = 320;
export const MAX_SIDE = 5120;
export const MAX_PIXELS = 5120 * 2880;
export const MIN_ZOOM = MIN_SCALE * 100;
export const MAX_ZOOM = 100;

export const POSITIONS = [
  'top-left', 'top', 'top-right',
  'left', 'center', 'right',
  'bottom-left', 'bottom', 'bottom-right',
] as const;
export type Position = (typeof POSITIONS)[number];

export interface WallpaperOptions {
  width: number;
  height: number;
  target: Target;
  at: Position;
  /** MIN_ZOOM to MAX_ZOOM: the chart's size as a percentage of the largest that fits. */
  zoom: number;
}

/** A phone is held upright, a computer screen is wide. Either can be overridden. */
export const targetFor = (width: number, height: number): Target => (height >= width ? 'lock' : 'desktop');

/** Full size under a lock screen's clock; smaller on a desktop, where it would fill the screen edge to edge. */
export const zoomFor = (target: Target): number => (target === 'lock' ? 100 : 70);

export function sizeProblem(width: number, height: number): string | null {
  if (!Number.isInteger(width) || !Number.isInteger(height)) return 'The size is two whole numbers of pixels, like 1179x2556.';
  if (width < MIN_SIDE || height < MIN_SIDE) return `The smallest picture is ${MIN_SIDE} pixels a side.`;
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) return 'The largest picture is 5120 by 2880 pixels.';
  return null;
}

export function pictureRequest({ width, height, target, at, zoom }: WallpaperOptions): PictureRequest {
  const place = POSITIONS.indexOf(at);
  return { width, height, target, ax: (place % 3) / 2, ay: Math.floor(place / 3) / 2, scale: zoom / 100 };
}

/** The part of an address after the `?`. */
export function optionsQuery(options: WallpaperOptions, timeZone: string): string {
  const query = new URLSearchParams({
    size: `${options.width}x${options.height}`,
    for: options.target,
    at: options.at,
    zoom: String(options.zoom),
    tz: timeZone,
  });
  // Easier to read, and to check by eye in a shortcut.
  return query.toString().replace(/%2F/g, '/');
}

export type ParsedOptions = { options: WallpaperOptions; timeZone: string } | { problem: string };

/** Read an address's choices. Only `size` has to be there. */
export function parseOptions(query: URLSearchParams): ParsedOptions {
  const size = /^(\d{1,5})x(\d{1,5})$/.exec(query.get('size') ?? '');
  if (!size) return { problem: 'Add the screen size to the address, like ?size=1179x2556.' };
  const width = Number(size[1]);
  const height = Number(size[2]);
  const problem = sizeProblem(width, height);
  if (problem) return { problem };

  const target = query.get('for') ?? targetFor(width, height);
  if (target !== 'lock' && target !== 'desktop') return { problem: 'for is lock or desktop.' };

  const at = query.get('at') ?? 'center';
  if (!(POSITIONS as readonly string[]).includes(at)) return { problem: `at is one of: ${POSITIONS.join(', ')}.` };

  const zoomText = query.get('zoom') ?? String(zoomFor(target));
  const zoom = Number(zoomText);
  if (!/^\d{1,3}$/.test(zoomText) || zoom < MIN_ZOOM || zoom > MAX_ZOOM) return { problem: `zoom is a whole number from ${MIN_ZOOM} to ${MAX_ZOOM}.` };

  const timeZone = query.get('tz') ?? 'UTC';
  if (timeZone.length > 64 || !isTimeZone(timeZone)) return { problem: 'tz is a time zone name, like Europe/London.' };

  return { options: { width, height, target, at: at as Position, zoom }, timeZone };
}

function isTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Today's date in a time zone, as the local-midnight Date the week maths
 * expects. The server's own clock is UTC, up to 14 hours from the user's:
 * without this the week would turn over in the middle of their day.
 */
export function todayIn(timeZone: string, now: Date = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return parseLocalDate(`${part('year')}-${part('month')}-${part('day')}`);
}
