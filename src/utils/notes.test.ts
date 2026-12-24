import { describe, it, expect } from 'vitest';
import { notesByWeek, notesOnCalendar, readNotes, withNote } from './notes';
import { parseLocalDate } from './dateCalculations';

const birth = parseLocalDate('1990-03-12');

describe('week notes', () => {
  it('are stored under the first day of the week', () => {
    expect(withNote(birth, {}, 1873, ' Moved house ')).toEqual({ '2026-03-12': 'Moved house' });
  });

  it('replace the one already there, and go when blanked', () => {
    const notes = withNote(birth, { '2026-03-14': 'Old', '2020-01-01': 'Other' }, 1873, 'New');
    expect(notes).toEqual({ '2026-03-12': 'New', '2020-01-01': 'Other' });
    expect(withNote(birth, notes, 1873, '  ')).toEqual({ '2020-01-01': 'Other' });
  });

  it('follow their day when the birth date is corrected, joining if two meet', () => {
    const notes = { '2026-03-12': 'First', '2026-03-18': 'Second' };
    expect(notesByWeek(birth, notes)).toEqual(new Map([[1873, 'First\nSecond']]));
    expect(notesByWeek(parseLocalDate('1990-03-14'), notes).size).toBe(2);
  });

  it('have a square only between the birth date and the end of the calendar', () => {
    const notes = { '1990-05-14': 'first steps', '2019-06-17': 'wedding', '2085-01-01': 'far off' };
    const on = (born: string, endAge: number) => Object.values(notesOnCalendar(parseLocalDate(born), endAge, notes));
    expect(on('1990-03-12', 90)).toEqual(['first steps', 'wedding']);
    expect(on('1991-03-12', 90)).toEqual(['wedding']);
    expect(on('1990-03-12', 100)).toEqual(['first steps', 'wedding', 'far off']);
  });

  it('are checked when read from a file', () => {
    expect(readNotes({ '2026-03-12': 'ok', '2026-02-31': 'no such day', __proto__: 'x', '2026-03-13': 5, '2026-03-14': ' ' }))
      .toEqual({ '2026-03-12': 'ok' });
    expect(readNotes('nope')).toEqual({});
  });
});
