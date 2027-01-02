import { describe, expect, it } from 'vitest';
import { calculateWeekNumber, parseLocalDate, parseStrictDate } from '@/utils/dateCalculations';
import { dayNumber, dayOf, readDay, weekCounter } from './days';

/** A small generator with a seed, so a failure can be run again. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}
const pad = (value: number, length = 2) => String(value).padStart(length, '0');

describe('dayNumber', () => {
  it('counts days as Date does, for every day of three centuries and the years Date treats oddly', () => {
    let expected = Date.UTC(1850, 0, 1) / 86_400_000;
    for (let year = 1850; year <= 2150; year++) {
      for (let month = 1; month <= 12; month++) {
        const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
        for (let day = 1; day <= days; day++) {
          if (dayNumber(year, month, day) !== expected) throw new Error(`${year}-${month}-${day}`);
          expected++;
        }
      }
    }
    for (const [year, month, day] of [[100, 1, 1], [400, 2, 29], [1582, 10, 10], [1600, 2, 29], [1900, 3, 1], [9999, 12, 31]]) {
      const date = new Date(Date.UTC(2000, month - 1, day));
      date.setUTCFullYear(year);
      expect(dayNumber(year, month, day), `${year}-${month}-${day}`).toBe(date.getTime() / 86_400_000);
    }
  });
});

describe('readDay', () => {
  it('takes and turns away exactly the dates the app does', () => {
    const next = random(7);
    const values = [
      '1990-03-12', '2024-02-29', '2023-02-29', '1900-02-29', '2000-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00',
      '0099-12-31', '0100-01-01', '0000-01-01', '9999-12-31', '1990-3-12', '1990-03-12 ', ' 1990-03-12', '1990/03/12', '19900312',
      '1990-03-12T00:00', '', 'today', '١٩٩٠-٠٣-١٢', '1990-03-1２', '-990-03-12', '+1990-03-12',
    ];
    for (let n = 0; n < 4000; n++) values.push(`${pad(Math.floor(next() * 2300), 4)}-${pad(Math.floor(next() * 14))}-${pad(Math.floor(next() * 33))}`);
    for (const value of values) {
      const date = parseStrictDate(value);
      expect(readDay(value), value).toEqual(date ? dayOf(date) : null);
    }
  });
});

describe('weekCounter', () => {
  it('numbers every day as the calendar does, whatever the birthday', () => {
    const next = random(11);
    const births = ['1990-03-12', '1988-02-29', '2000-02-29', '1900-02-28', '1999-12-31', '2001-01-01', '1996-03-01'];
    for (let n = 0; n < 40; n++) births.push(`${1900 + Math.floor(next() * 130)}-${pad(1 + Math.floor(next() * 12))}-${pad(1 + Math.floor(next() * 28))}`);
    for (const birth of births) {
      const birthDate = parseLocalDate(birth);
      const weekOf = weekCounter(readDay(birth)!);
      const start = dayNumber(birthDate.getFullYear(), birthDate.getMonth() + 1, birthDate.getDate());
      // Every day of the first five years, then days scattered over 125.
      const offsets = Array.from({ length: 1830 }, (_, i) => i);
      for (let n = 0; n < 1500; n++) offsets.push(Math.floor(next() * 125 * 365.25));
      for (const offset of offsets) {
        const date = new Date(birthDate.getFullYear(), birthDate.getMonth(), birthDate.getDate() + offset);
        const week = weekOf(date.getFullYear(), date.getMonth() + 1, date.getDate());
        if (week !== calculateWeekNumber(birthDate, date)) throw new Error(`${birth} + ${offset} days: ${week}, the calendar says ${calculateWeekNumber(birthDate, date)}`);
        expect(dayNumber(date.getFullYear(), date.getMonth() + 1, date.getDate())).toBe(start + offset);
      }
    }
  });

  it('puts the days before birth before week 1', () => {
    const weekOf = weekCounter(readDay('1990-03-12')!);
    expect(weekOf(1990, 3, 12)).toBe(1);
    expect(weekOf(1990, 3, 11)).toBeLessThan(1);
    expect(weekOf(1985, 6, 1)).toBeLessThan(1);
    expect(weekOf(1990, 3, 19)).toBe(2);
  });
});
