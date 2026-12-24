import { calculateTotalWeeks, calculateWeekNumber, formatDateForInput, getWeekDate, parseStrictDate } from './dateCalculations';

/**
 * Notes on single weeks, stored by calendar day rather than week number: the
 * day keeps its meaning if the birth date is corrected later, and the number
 * would not. That correction can land two notes in one week, so reading joins
 * them and writing folds them into one.
 */
export type Notes = Record<string, string>;

export const MAX_NOTE_LENGTH = 500;

const weekOf = (birthDate: Date, day: string): number | null => {
  const date = parseStrictDate(day);
  return date && calculateWeekNumber(birthDate, date);
};

export function notesByWeek(birthDate: Date, notes: Notes): Map<number, string> {
  const byWeek = new Map<number, string>();
  for (const day of Object.keys(notes).sort()) {
    const week = weekOf(birthDate, day);
    if (week === null) continue;
    const earlier = byWeek.get(week);
    byWeek.set(week, earlier ? `${earlier}\n${notes[day]}` : notes[day]);
  }
  return byWeek;
}

/**
 * The notes that have a square on a calendar of this length. One written
 * before a later birth date, or past a shorter end, stays stored and comes
 * back if the details change again, but nothing shows it meanwhile.
 */
export function notesOnCalendar(birthDate: Date, endAge: number, notes: Notes): Notes {
  const lastWeek = calculateTotalWeeks(endAge);
  return Object.fromEntries(
    Object.entries(notes).filter(([day]) => {
      const week = weekOf(birthDate, day);
      return week !== null && week >= 1 && week <= lastWeek;
    })
  );
}

/** Set the note for a week, or remove it if the text is blank. */
export function withNote(birthDate: Date, notes: Notes, weekNumber: number, text: string): Notes {
  const next = Object.fromEntries(Object.entries(notes).filter(([day]) => weekOf(birthDate, day) !== weekNumber));
  const trimmed = text.trim();
  if (trimmed) next[formatDateForInput(getWeekDate(birthDate, weekNumber))] = trimmed;
  return next;
}

/** Only real days with real text, from a file or link nobody has checked. */
export function readNotes(raw: unknown): Notes {
  if (typeof raw !== 'object' || raw === null) return {};
  // Two notes joined can run past the limit for one, so the cap here is looser.
  return Object.fromEntries(
    Object.entries(raw)
      .filter((entry): entry is [string, string] =>
        parseStrictDate(entry[0]) !== null && typeof entry[1] === 'string' && entry[1].trim() !== '')
      .map(([day, text]) => [day, text.slice(0, MAX_NOTE_LENGTH * 4)])
  );
}
