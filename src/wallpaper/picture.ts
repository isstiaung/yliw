/**
 * Draws a wallpaper: the calendar's squares, and nothing else, as a PNG.
 */
import { parseLocalDate, WEEKS_PER_YEAR } from '../utils/dateCalculations';
import { WallpaperData } from './data';
import { dayNumber, dayOf, weekCounter } from './days';
import { Layout, layoutWallpaper, LayoutRequest, placeOf, weekAt } from './layout';
import { encodePng, Rgb, RowRun, SEGMENT } from './png';

/** Places in the palette. Paper is 0, which is what a new row is filled with. */
const FUTURE = 1;
const PAST = 2;
const CURRENT = 3;

const rgbOf = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

export interface PaintedWeeks {
  /** One palette index per week, from birth. */
  cells: Uint8Array;
  palette: Rgb[];
  /** This week, counted from 0, or -1 if today is not on the calendar. */
  current: number;
}

/**
 * The colour of every week. The rules are the calendar's own (see
 * eventsPerWeek in utils/dateCalculations): a milestone's colour beats lived,
 * future and this week, the shortest milestone wins a shared week, and a tie
 * goes to the one added first.
 *
 * The calendar lists every milestone on every week it covers, which is a
 * thousand milestones times six thousand weeks for the largest data anyone
 * could store. Here each week is painted once, by its winner: milestones are
 * taken best first, and a pointer skips the weeks already taken.
 */
export function paintWeeks(data: WallpaperData, today: Date): PaintedWeeks {
  const weekOf = weekCounter(dayOf(parseLocalDate(data.birthDate)));
  const now = dayOf(today);
  const todayNumber = dayNumber(now.year, now.month, now.day);
  const total = data.endAge * WEEKS_PER_YEAR;
  const thisWeek = weekOf(now.year, now.month, now.day); // counted from 1

  const palette: Rgb[] = [data.colours.paper, data.colours.future, data.colours.past, data.colours.current].map(rgbOf);
  const known = new Map<string, number>();
  const indexOf = (hex: string): number => {
    let index = known.get(hex);
    if (index !== undefined) return index;
    const rgb = rgbOf(hex);
    if (palette.length < 256) {
      index = palette.push(rgb) - 1;
    } else {
      // A palette holds 256 colours. Past that, the closest one already in it.
      index = 4;
      let best = Infinity;
      for (let i = 4; i < palette.length; i++) {
        const distance = (palette[i][0] - rgb[0]) ** 2 + (palette[i][1] - rgb[1]) ** 2 + (palette[i][2] - rgb[2]) ** 2;
        if (distance < best) {
          best = distance;
          index = i;
        }
      }
    }
    known.set(hex, index);
    return index;
  };

  const cells = new Uint8Array(total);
  for (let week = 0; week < total; week++) cells[week] = week + 1 < thisWeek ? PAST : week + 1 === thisWeek ? CURRENT : FUTURE;

  const ranked = data.events
    .map((event, order) => {
      const start = dayOf(parseLocalDate(event.start));
      // An ongoing milestone ends today, or on its own first day if that is still to come.
      const end = !event.ongoing ? dayOf(parseLocalDate(event.end)) : dayNumber(start.year, start.month, start.day) > todayNumber ? start : now;
      const startWeek = weekOf(start.year, start.month, start.day);
      const endWeek = weekOf(end.year, end.month, end.day);
      return { colour: event.colour, order, startWeek, endWeek, span: endWeek - startWeek };
    })
    .sort((a, b) => a.span - b.span || a.order - b.order);

  // next[w] is the first week at or after w that no milestone has taken.
  const next = new Int32Array(total + 2);
  for (let week = 0; week < next.length; week++) next[week] = week;
  const firstFree = (week: number): number => {
    let root = week;
    while (next[root] !== root) root = next[root];
    while (next[week] !== root) {
      const step = next[week];
      next[week] = root;
      week = step;
    }
    return root;
  };

  for (const { colour, startWeek, endWeek } of ranked) {
    const from = Math.max(startWeek, 1);
    const to = Math.min(endWeek, total);
    if (from > to) continue;
    const index = indexOf(colour);
    for (let week = firstFree(from); week <= to; week = firstFree(week)) {
      cells[week - 1] = index;
      next[week] = week + 1;
    }
  }

  return { cells, palette, current: thisWeek >= 1 && thisWeek <= total ? thisWeek - 1 : -1 };
}

/** How far a square's corners are cut back, in pixels. Flat colours only: no blending. */
const cornerFor = (cell: number): number => (cell >= 12 ? 2 : cell >= 5 ? 1 : 0);

/**
 * This week is drawn a little larger than the rest, in the this-week colour,
 * so it can be found whatever colour its milestone is.
 */
const haloFor = (layout: Layout): number => (layout.gap > 2 ? layout.gap - 1 : 1);

/** Add to `into` the part of a row from pixel `from` up to `to`. */
function slice(segments: ArrayLike<number>, from: number, to: number, into: number[]): void {
  let start = 0;
  for (let i = 0; i < segments.length && start < to; i += SEGMENT) {
    const value = segments[i];
    const count = segments[i + 1];
    const second = segments[i + 2];
    const secondCount = segments[i + 3];
    const times = segments[i + 4];
    const pair = count + secondCount;
    const end = start + pair * times;
    if (end > from) {
      if (start >= from && end <= to) into.push(value, count, second, secondCount, times);
      else {
        // The part of one pair that is inside, as plain runs.
        const clip = (index: number): void => {
          const at = start + index * pair;
          const first = Math.min(at + count, to) - Math.max(at, from);
          if (first > 0) into.push(value, first, 0, 0, 1);
          const rest = Math.min(at + pair, to) - Math.max(at + count, from);
          if (rest > 0) into.push(second, rest, 0, 0, 1);
        };
        // Pairs `whole` up to `after` are wholly inside; the one before and the one at `after` may be cut.
        const whole = Math.max(0, Math.ceil((from - start) / pair));
        const after = Math.min(times, Math.floor((to - start) / pair));
        if (whole > 0) clip(whole - 1);
        if (after > whole) into.push(value, count, second, secondCount, after - whole);
        if (after < times && after !== whole - 1) clip(after);
      }
    }
    start = end;
  }
}

/**
 * The picture, top to bottom, as rows and how often each repeats.
 *
 * Nothing here is done per pixel, or even per pixel row. A row of the chart
 * is worked out once per year (or per week, on a wide picture) as stretches
 * of like squares, and each stretch is one segment: a square, the gap after
 * it, and how many times. This week is cut into the few rows that cross it.
 */
function rowsOf(width: number, height: number, layout: Layout, { cells, current }: PaintedWeeks): RowRun[] {
  const { pitch, cell, gap, x: left, y: top, columns, rows } = layout;
  const corner = cornerFor(cell);
  const halo = haloFor(layout);
  const [todayColumn, todayRow] = current >= 0 ? placeOf(layout, current) : [-1, -1];
  const todayX = left + todayColumn * pitch;
  const todayY = top + todayRow * pitch;
  const total = cells.length;
  const paper = [0, width, 0, 0, 1];

  /** A row of squares, `cut` pixels in from each square's sides: the chamfered corners. */
  const segmentsFor = (gridRow: number, cut: number): number[] => {
    const segments: number[] = [];
    if (left + cut > 0) segments.push(0, left + cut, 0, 0, 1);
    const square = cell - 2 * cut;
    const between = gap + 2 * cut;
    // What is left after the last square is paper to the edge, not a gap.
    const after = width - (left + (columns - 1) * pitch + cell - cut);
    let column = 0;
    while (column < columns) {
      const week = weekAt(layout, column, gridRow);
      const value = week < total ? cells[week] : 0;
      let end = column + 1;
      while (end < columns) {
        const next = weekAt(layout, end, gridRow);
        if ((next < total ? cells[next] : 0) !== value) break;
        end++;
      }
      const last = end === columns;
      const times = end - column - (last ? 1 : 0);
      if (times > 0) segments.push(value, square, 0, between, times);
      if (last) segments.push(value, square, 0, after, 1);
      column = end;
    }
    return segments;
  };

  /**
   * The same row with this week drawn over it: a border in the this-week
   * colour, so it can be found whatever colour its milestone is, and on the
   * rows through the square itself, the square inside it.
   */
  const borderFrom = Math.max(0, todayX - halo);
  const borderTo = Math.min(width, todayX + cell + halo);
  const withToday = (segments: ArrayLike<number>, square: boolean): number[] => {
    const row: number[] = [];
    slice(segments, 0, borderFrom, row);
    if (!square) row.push(CURRENT, borderTo - borderFrom, 0, 0, 1);
    else {
      if (todayX > borderFrom) row.push(CURRENT, todayX - borderFrom, 0, 0, 1);
      row.push(cells[current], cell, 0, 0, 1);
      if (borderTo > todayX + cell) row.push(CURRENT, borderTo - todayX - cell, 0, 0, 1);
    }
    slice(segments, borderTo, width, row);
    return row;
  };

  // Rows from bandTop up to bandEnd cross this week or the border round it.
  const bandTop = current >= 0 ? todayY - halo : height;
  const bandEnd = current >= 0 ? todayY + cell + halo : height;
  const out: RowRun[] = [];
  let y = 0;
  const emit = (segments: ArrayLike<number>, count: number): void => {
    const end = y + count;
    while (y < end) {
      let until: number;
      if (y < bandTop || y >= bandEnd) {
        until = y < bandTop ? Math.min(end, bandTop) : end;
        out.push({ segments, repeat: until - y });
      } else {
        const square = y >= todayY && y < todayY + cell;
        until = Math.min(end, square ? todayY + cell : y < todayY ? todayY : bandEnd);
        out.push({ segments: withToday(segments, square), repeat: until - y });
      }
      y = until;
    }
  };

  if (top > 0) emit(paper, top);
  for (let gridRow = 0; gridRow < rows; gridRow++) {
    const cuts: number[][] = [];
    for (let cut = 0; cut <= corner; cut++) cuts.push(segmentsFor(gridRow, cut));
    for (let cut = corner; cut >= 1; cut--) emit(cuts[cut], 1);
    emit(cuts[0], cell - 2 * corner);
    for (let cut = 1; cut <= corner; cut++) emit(cuts[cut], 1);
    const below = gridRow < rows - 1 ? gap : height - y;
    if (below > 0) emit(paper, below);
  }
  return out;
}

export type PictureRequest = Omit<LayoutRequest, 'years'>;

/** Whether a picture of this size can hold this calendar at all. */
export const fits = (data: WallpaperData, request: PictureRequest): boolean => layoutWallpaper({ ...request, years: data.endAge }) !== null;

/** The wallpaper as the rows the PNG is written from, or null if the picture is too small for this calendar. */
export function wallpaperRows(data: WallpaperData, request: PictureRequest, today: Date): { palette: Rgb[]; rows: RowRun[] } | null {
  const layout = layoutWallpaper({ ...request, years: data.endAge });
  if (!layout) return null;
  const painted = paintWeeks(data, today);
  return { palette: painted.palette, rows: rowsOf(request.width, request.height, layout, painted) };
}

/** The wallpaper as PNG bytes, or null if the picture is too small for this calendar. */
export function drawWallpaper(data: WallpaperData, request: PictureRequest, today: Date): Uint8Array | null {
  const picture = wallpaperRows(data, request, today);
  return picture && encodePng(request.width, request.height, picture.palette, picture.rows);
}
