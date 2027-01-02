/**
 * Where the chart sits on a wallpaper. Pure numbers: the same code runs in the
 * browser, for the preview and the download, and in the Worker, for the live
 * picture, so the two can never disagree.
 */
import { WEEKS_PER_YEAR } from '../utils/dateCalculations';

/** What the picture is for, which decides how much of it the device covers. */
export type Target = 'lock' | 'desktop';

/**
 * The share of the picture a device draws over. A lock screen puts the clock
 * and date across the top third and buttons along the bottom; a desktop has a
 * menu bar above and a Dock or taskbar below. Estimates, erring on the side of
 * leaving room: a chart under the clock is worse than a slightly smaller chart.
 */
const INSETS: Record<Target, { top: number; bottom: number; side: number }> = {
  lock: { top: 0.3, bottom: 0.12, side: 0.07 },
  desktop: { top: 0.045, bottom: 0.09, side: 0.04 },
};

export const MIN_SCALE = 0.4;
/** Squares smaller than this stop reading as squares. */
const MIN_PITCH = 2;

export interface LayoutRequest {
  width: number;
  height: number;
  /** Rows of the calendar: one per year of life. */
  years: number;
  target: Target;
  /** Where the chart sits in the free space: 0 is left or top, 0.5 the centre, 1 right or bottom. */
  ax: number;
  ay: number;
  /** MIN_SCALE to 1: the share of the largest chart that fits. */
  scale: number;
}

export interface Layout {
  /** Upright pictures run the years down; wide ones run them across. */
  upright: boolean;
  columns: number;
  rows: number;
  /** Distance from one square to the next, and the square and gap it is made of. All whole pixels. */
  pitch: number;
  cell: number;
  gap: number;
  /** The chart's top-left corner and size. */
  x: number;
  y: number;
  chartWidth: number;
  chartHeight: number;
  /** The part of the picture the device leaves clear. */
  free: { left: number; top: number; right: number; bottom: number };
}

const gapFor = (pitch: number): number => Math.max(1, Math.round(pitch * 0.22));

/** The layout, or null if the picture is too small to hold this calendar. */
export function layoutWallpaper({ width, height, years, target, ax, ay, scale }: LayoutRequest): Layout | null {
  const upright = height >= width;
  const inset = INSETS[target];
  const side = Math.round(width * inset.side);
  const free = { left: side, top: Math.round(height * inset.top), right: width - side, bottom: height - Math.round(height * inset.bottom) };
  const freeWidth = free.right - free.left;
  const freeHeight = free.bottom - free.top;

  const columns = upright ? WEEKS_PER_YEAR : years;
  const rows = upright ? years : WEEKS_PER_YEAR;

  // Whole pixels throughout, so every square and every gap is the same size.
  // The gap after the last square is not drawn, so n squares take n pitches less one gap.
  const fits = (pitch: number): boolean => {
    const gap = gapFor(pitch);
    return columns * pitch - gap <= freeWidth && rows * pitch - gap <= freeHeight;
  };
  let largest = Math.floor(Math.min((freeWidth + 1) / columns, (freeHeight + 1) / rows)) + 1;
  while (largest >= MIN_PITCH && !fits(largest)) largest--;
  if (largest < MIN_PITCH) return null;

  const share = Math.min(1, Math.max(MIN_SCALE, scale));
  const pitch = Math.max(MIN_PITCH, Math.floor(largest * share));
  const gap = gapFor(pitch);
  const chartWidth = columns * pitch - gap;
  const chartHeight = rows * pitch - gap;
  const within = (value: number): number => Math.min(1, Math.max(0, value));

  return {
    upright,
    columns,
    rows,
    pitch,
    cell: pitch - gap,
    gap,
    x: free.left + Math.round((freeWidth - chartWidth) * within(ax)),
    y: free.top + Math.round((freeHeight - chartHeight) * within(ay)),
    chartWidth,
    chartHeight,
    free,
  };
}

/** Column and row of a week, counted from 0 at birth. */
export function placeOf(layout: Layout, week: number): [column: number, row: number] {
  const year = Math.floor(week / WEEKS_PER_YEAR);
  const inYear = week % WEEKS_PER_YEAR;
  return layout.upright ? [inYear, year] : [year, inYear];
}

/** The week drawn at a column and row: the inverse of placeOf. */
export function weekAt(layout: Layout, column: number, row: number): number {
  return layout.upright ? row * WEEKS_PER_YEAR + column : column * WEEKS_PER_YEAR + row;
}
