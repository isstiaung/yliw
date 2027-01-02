/**
 * Draws a wallpaper: the calendar's squares, and nothing else, as a PNG.
 */
import { calculateWeekNumber, parseLocalDate, WEEKS_PER_YEAR } from '../utils/dateCalculations';
import { WallpaperData } from './data';
import { Layout, layoutWallpaper, LayoutRequest, placeOf, weekAt } from './layout';
import { encodePng, Rgb, RowRun } from './png';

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
  const birth = parseLocalDate(data.birthDate);
  const total = data.endAge * WEEKS_PER_YEAR;
  const thisWeek = calculateWeekNumber(birth, today); // counted from 1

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
      const start = parseLocalDate(event.start);
      const end = event.ongoing ? (start > today ? start : today) : parseLocalDate(event.end);
      const startWeek = calculateWeekNumber(birth, start);
      const endWeek = calculateWeekNumber(birth, end);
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

function* rowsOf(width: number, height: number, layout: Layout, { cells, current }: PaintedWeeks): Generator<RowRun> {
  const { pitch, cell, x: left, y: top, columns, rows, chartHeight } = layout;
  const corner = cornerFor(cell);
  const halo = haloFor(layout);
  const [todayColumn, todayRow] = current >= 0 ? placeOf(layout, current) : [-1, -1];
  const todayX = left + todayColumn * pitch;
  const todayY = top + todayRow * pitch;
  const total = cells.length;

  /** Rows with the same key are identical. Negative: a row of bare paper. */
  const keyOf = (y: number): number => {
    if (current >= 0 && y >= todayY - halo && y < todayY + cell + halo) return 1e9 + y; // each its own
    const within = y - top;
    if (within < 0 || within >= chartHeight) return -1;
    const inRow = within % pitch;
    if (inRow >= cell) return -1;
    const cut = inRow < corner ? corner - inRow : inRow >= cell - corner ? corner - (cell - 1 - inRow) : 0;
    return Math.floor(within / pitch) * (corner + 1) + cut;
  };

  const build = (y: number): Uint8Array => {
    const row = new Uint8Array(width); // all paper
    const within = y - top;
    if (within >= 0 && within < chartHeight && within % pitch < cell) {
      const gridRow = Math.floor(within / pitch);
      const inRow = within % pitch;
      const cut = inRow < corner ? corner - inRow : inRow >= cell - corner ? corner - (cell - 1 - inRow) : 0;
      if (gridRow < rows) {
        for (let column = 0; column < columns; column++) {
          const week = weekAt(layout, column, gridRow);
          if (week >= total) continue;
          const x = left + column * pitch;
          row.fill(cells[week], x + cut, x + cell - cut);
        }
      }
    }
    if (current >= 0 && y >= todayY - halo && y < todayY + cell + halo) {
      row.fill(CURRENT, Math.max(0, todayX - halo), Math.min(width, todayX + cell + halo));
      if (y >= todayY && y < todayY + cell) row.fill(cells[current], todayX, todayX + cell);
    }
    return row;
  };

  let y = 0;
  while (y < height) {
    const key = keyOf(y);
    let end = y + 1;
    while (end < height && keyOf(end) === key) end++;
    yield { row: build(y), repeat: end - y };
    y = end;
  }
}

export type PictureRequest = Omit<LayoutRequest, 'years'>;

/** The wallpaper as PNG bytes, or null if the picture is too small for this calendar. */
export function drawWallpaper(data: WallpaperData, request: PictureRequest, today: Date): Uint8Array | null {
  const layout = layoutWallpaper({ ...request, years: data.endAge });
  if (!layout) return null;
  const painted = paintWeeks(data, today);
  return encodePng(request.width, request.height, painted.palette, rowsOf(request.width, request.height, layout, painted));
}
