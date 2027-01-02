/**
 * The calendar's date rules in whole numbers.
 *
 * utils/dateCalculations answers the same questions with Date objects, which
 * is right for the app and too slow for the server: a thousand milestones
 * cost more there than drawing the picture. These give the same answers (the
 * tests compare them, date for date) from a count of days.
 */
import { WEEKS_PER_YEAR } from '../utils/dateCalculations';

export interface Day {
  year: number;
  month: number;
  day: number;
}

const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysIn = (year: number, month: number): number => (month === 2 && isLeap(year) ? 29 : DAYS_IN_MONTH[month - 1]);

/** Days since 1 January 1970 in the Gregorian calendar, which is the one Date uses for every year. */
export function dayNumber(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

const STRICT = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * `YYYY-MM-DD` as its parts, or null if it is not a date: as parseStrictDate,
 * which also turns away years before 100 (Date reads those as 19xx).
 */
export function readDay(value: string): Day | null {
  const match = STRICT.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 100 || month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
  return { year, month, day };
}

/** The parts of a Date, as the local calendar has it. */
export const dayOf = (date: Date): Day => ({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });

/**
 * Week numbers for one birth date, counted from 1 as calculateWeekNumber
 * counts them: a row starts on each birthday and holds 52 weeks, the last one
 * taking the year's odd day or two. A 29 February birthday falls on the 28th
 * in other years. Dates before birth give zero and below.
 */
export function weekCounter(birth: Day): (year: number, month: number, day: number) => number {
  const leapDay = birth.month === 2 && birth.day === 29;
  const birthdayIn = (year: number): number => dayNumber(year, birth.month, leapDay && !isLeap(year) ? 28 : birth.day);
  return (year, month, day) => {
    const target = dayNumber(year, month, day);
    let age = year - birth.year;
    let birthday = birthdayIn(year);
    if (birthday > target) {
      age -= 1;
      birthday = birthdayIn(year - 1);
    }
    return age * WEEKS_PER_YEAR + Math.min(Math.floor((target - birthday) / 7), WEEKS_PER_YEAR - 1) + 1;
  };
}
