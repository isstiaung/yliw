import { addDays, addYears, differenceInCalendarDays } from 'date-fns';
import { WeekData, LifeEvent } from '@/types';

/**
 * Week maths.
 *
 * Every row of the grid is one year of life and starts exactly on a birthday.
 * Cell i of a row covers days 7i..7i+6 after that birthday. A year is 365 or
 * 366 days and 52 weeks is 364, so the last cell of each row absorbs the extra
 * one or two days — an 8- or 9-day "week".
 *
 * The alternative, a flat 52 weeks per year counted from birth, drifts about a
 * day and a quarter per row: by row 90 the "age 89" row starts about three
 * months late. Anchoring rows to birthdays keeps the grid 52 wide while making
 * every age label exact.
 */

export const WEEKS_PER_YEAR = 52;

/** The longest calendar, for setup, import and share links alike. */
export const MAX_END_AGE = 120;

/**
 * Parse a `YYYY-MM-DD` value from an <input type="date"> as a *local* date.
 * `new Date('YYYY-MM-DD')` parses as UTC midnight, which shifts the calendar
 * day for any user not on UTC. Building the date from parts keeps it local.
 */
export function parseLocalDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * Parse `YYYY-MM-DD` as a local date, or null if it is not one. Unlike
 * parseLocalDate this rejects dates that roll over, such as 2020-02-31.
 */
export function parseStrictDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = parseLocalDate(value);
  const [year, month, day] = value.split('-').map(Number);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

/** Format a Date as `YYYY-MM-DD` using local parts (inverse of parseLocalDate). */
export function formatDateForInput(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Midnight local time, so time-of-day never shifts a date across a cell. */
const startOfDay = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/**
 * The birthday that starts year `age` of life. date-fns clamps a 29 February
 * birthday to 28 February in common years, and ageAt uses this same function,
 * so the two can never disagree about which row a date falls in.
 *
 * The outer startOfDay matters where clocks once skipped midnight on the birth
 * date (Santiago, Cairo, Beirut…): that day starts at 01:00, and every later
 * birthday would inherit the hour and count as not yet reached at midnight.
 */
export function birthdayAt(birthDate: Date, age: number): Date {
  return startOfDay(addYears(startOfDay(birthDate), age));
}

/** The last day on a calendar of this length: the day before that birthday. */
export function lastDayAt(birthDate: Date, endAge: number): Date {
  return addDays(birthdayAt(birthDate, endAge), -1);
}

/** Completed years of life on a date: the row it falls in. Negative before birth. */
export function ageAt(birthDate: Date, date: Date): number {
  const target = startOfDay(date);
  let age = target.getFullYear() - birthDate.getFullYear();
  if (birthdayAt(birthDate, age) > target) age -= 1;
  return age;
}

/** 1-based cell number for a date. Week 1 starts on the day of birth. */
export function calculateWeekNumber(birthDate: Date, targetDate: Date): number {
  const age = ageAt(birthDate, targetDate);
  const daysIntoYear = differenceInCalendarDays(startOfDay(targetDate), birthdayAt(birthDate, age));
  const column = Math.min(Math.floor(daysIntoYear / 7), WEEKS_PER_YEAR - 1);
  return age * WEEKS_PER_YEAR + column + 1;
}

export function calculateTotalWeeks(endAge: number): number {
  return endAge * WEEKS_PER_YEAR;
}

/** First day of a cell (inverse of calculateWeekNumber). */
export function getWeekDate(birthDate: Date, weekNumber: number): Date {
  const age = Math.floor((weekNumber - 1) / WEEKS_PER_YEAR);
  const column = (weekNumber - 1) % WEEKS_PER_YEAR;
  return addDays(birthdayAt(birthDate, age), column * 7);
}

/** Last day of a cell. Usually 6 days after the first; 7 or 8 for column 52. */
export function getWeekEndDate(birthDate: Date, weekNumber: number): Date {
  return addDays(getWeekDate(birthDate, weekNumber + 1), -1);
}

const weekRangeFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * The days a cell covers, in the viewer's locale: "12–18 May 2003",
 * "May 12 – 18, 2003", and so on. Formatted on demand for the one week being
 * looked at — across all 4,680 it costs tens of milliseconds.
 */
export function formatWeekRange(birthDate: Date, weekNumber: number): string {
  return weekRangeFormat.formatRange(getWeekDate(birthDate, weekNumber), getWeekEndDate(birthDate, weekNumber));
}

export function mapDateToWeek(birthDate: Date, eventDate: Date): number {
  return calculateWeekNumber(birthDate, eventDate);
}

export function mapDateRangeToWeeks(
  birthDate: Date,
  startDate: Date,
  endDate: Date
): { startWeek: number; endWeek: number } {
  return {
    startWeek: calculateWeekNumber(birthDate, startDate),
    endWeek: calculateWeekNumber(birthDate, endDate),
  };
}

/**
 * End every ongoing milestone today. The stored end date is only where it had
 * got to when it was last saved. Returns the same array if nothing moved, so
 * it is safe to call on every render.
 */
export function resolveOngoing(birthDate: Date, events: LifeEvent[], today: Date): LifeEvent[] {
  let moved = false;
  const resolved = events.map(event => {
    if (!event.ongoing) return event;
    const endDate = event.startDate > today ? event.startDate : startOfDay(today);
    if (endDate.getTime() === event.endDate.getTime()) return event;
    moved = true;
    return { ...event, endDate, endWeekNumber: calculateWeekNumber(birthDate, endDate) };
  });
  return moved ? resolved : events;
}

/** "12/05/2003", "12/05/2003 – 01/06/2004", or "12/05/2003 – present". */
export function formatEventDates({ startDate, endDate, ongoing }: Pick<LifeEvent, 'startDate' | 'endDate' | 'ongoing'>): string {
  const start = startDate.toLocaleDateString();
  if (ongoing) return `${start} – present`;
  return startDate.toDateString() === endDate.toDateString() ? start : `${start} – ${endDate.toLocaleDateString()}`;
}

/** Age in completed years during a given week: weeks 1–52 are age 0, 53–104 age 1, … */
export function getAgeFromWeek(weekNumber: number): number {
  return Math.floor((weekNumber - 1) / WEEKS_PER_YEAR);
}

/**
 * Whether a row carries an age label. Row n is age n, the same age the tooltip
 * and screen reader give for its weeks, so the row labelled 35 is the year
 * from the 35th birthday to the 36th. The grid and the poster both use this.
 */
export const isLabelledAge = (age: number): boolean => age > 0 && age % 5 === 0;

/**
 * Events that will not fit on a calendar with this birth date and length,
 * wholly or in part. Used to warn before changing either one.
 */
export function eventsOffCalendar(birthDate: Date, endAge: number, events: LifeEvent[]): LifeEvent[] {
  const totalWeeks = calculateTotalWeeks(endAge);
  return events.filter(event => {
    const { startWeek, endWeek } = mapDateRangeToWeeks(birthDate, event.startDate, event.endDate);
    return startWeek < 1 || endWeek > totalWeeks;
  });
}

export interface LifeStats {
  lived: number;
  remaining: number;
  percentLived: number;
}

/**
 * The stats under the grid. The app and the poster both show these, and
 * defining them once keeps the two from disagreeing: the current week counts
 * as neither lived nor remaining.
 */
export function summarizeWeeks(weeks: WeekData[]): LifeStats {
  const lived = weeks.filter(w => w.isPast).length;
  const remaining = weeks.filter(w => !w.isPast && !w.isCurrent).length;
  // Rounded, but never to "100%" with weeks still to come, or "0%" with weeks lived.
  const rounded = weeks.length ? Math.round((lived / weeks.length) * 100) : 0;
  const percentLived = lived === 0 ? 0 : lived === weeks.length ? 100 : Math.min(99, Math.max(1, rounded));
  return { lived, remaining, percentLived };
}

/**
 * The events in each week, by index from week 1.
 *
 * Week ranges come from the dates, never from the numbers stored on the
 * event: those go stale if the maths or the birth date ever change.
 *
 * Where events overlap, the shortest wins the square, so a one-week wedding
 * stays visible inside a four-year job. Ties go to the earlier-added event.
 * Every overlapping event is still listed on the week, for the tooltip and
 * the accessible name.
 */
function eventsPerWeek(birthDate: Date, events: LifeEvent[], totalWeeks: number): LifeEvent[][] {
  const ranked = events
    .map((event, order) => {
      const { startWeek, endWeek } = mapDateRangeToWeeks(birthDate, event.startDate, event.endDate);
      return { event, order, startWeek, endWeek, span: endWeek - startWeek };
    })
    .sort((a, b) => a.span - b.span || a.order - b.order);

  const perWeek: LifeEvent[][] = Array.from({ length: totalWeeks }, () => []);
  for (const { event, startWeek, endWeek } of ranked) {
    const from = Math.max(startWeek, 1);
    const to = Math.min(endWeek, totalWeeks);
    for (let week = from; week <= to; week++) perWeek[week - 1].push(event);
  }
  return perWeek;
}

/**
 * Lay another person's events over a calendar. `anchor` decides how the two
 * line up: the calendar's own birth date puts them on the days they happened,
 * the other person's puts them at the age they were.
 */
export function overlayEvents(weekData: WeekData[], anchor: Date, events: LifeEvent[]): WeekData[] {
  const perWeek = eventsPerWeek(anchor, events, weekData.length);
  return weekData.map((week, i) => (perWeek[i].length > 0 ? { ...week, others: perWeek[i] } : week));
}

/**
 * Whole weeks two people have both been alive: the weeks the younger has
 * lived, counted the way the grid counts them. A flat count of 7-day weeks
 * runs ahead of the grid by about a week every five years.
 */
export function weeksTogether(a: Date, b: Date, today: Date): number {
  return Math.max(0, calculateWeekNumber(a > b ? a : b, today) - 1);
}

export function generateWeekData(
  birthDate: Date,
  endAge: number,
  events: LifeEvent[],
  now: Date = new Date(),
  notes?: Map<number, string>
): WeekData[] {
  const totalWeeks = calculateTotalWeeks(endAge);
  const currentWeek = calculateWeekNumber(birthDate, now);

  const perWeek = eventsPerWeek(birthDate, events, totalWeeks);
  const weekData: WeekData[] = [];
  for (let weekNumber = 1; weekNumber <= totalWeeks; weekNumber++) {
    const weekEvents = perWeek[weekNumber - 1];
    weekData.push({
      weekNumber,
      year: Math.ceil(weekNumber / WEEKS_PER_YEAR),
      weekInYear: ((weekNumber - 1) % WEEKS_PER_YEAR) + 1,
      isPast: weekNumber < currentWeek,
      isCurrent: weekNumber === currentWeek,
      event: weekEvents[0],
      events: weekEvents,
      note: notes?.get(weekNumber),
    });
  }

  return weekData;
}
