import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  saveUserData, loadUserData, clearUserData, exportUserData, parseImport,
  loadDamagedData, discardDamagedData, deserializeUserData,
} from './localStorage';
import { parseLocalDate, formatDateForInput, calculateWeekNumber } from './dateCalculations';
import { UserData } from '@/types';
import { MAX_EVENTS, MAX_NAME_LENGTH, MAX_QUOTE_LENGTH, MAX_TITLE_LENGTH } from './limits';

/** Minimal in-memory Storage stand-in; this module is browser-only. */
class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const sample = (): UserData => ({
  name: 'Alex Rivera',
  birthDate: parseLocalDate('1990-03-12'),
  endAge: 90,
  quote: 'Memento mori',
  notes: { '2019-06-17': 'Rained all day' },
  events: [{
    id: 'e1',
    title: 'University',
    startDate: parseLocalDate('2008-09-15'),
    endDate: parseLocalDate('2012-06-10'),
    color: '#33718f',
    icon: 'Graduation',
    startWeekNumber: 967,
    endWeekNumber: 1161,
  }],
});

describe('save / load round trip', () => {
  it('returns null when nothing is stored', () => {
    expect(loadUserData()).toBeNull();
  });

  it('revives Dates as Date objects, not strings', () => {
    saveUserData(sample());
    const loaded = loadUserData()!;
    expect(loaded.birthDate).toBeInstanceOf(Date);
    expect(loaded.events[0].startDate).toBeInstanceOf(Date);
    expect(formatDateForInput(loaded.birthDate)).toBe('1990-03-12');
  });

  it('preserves the scalar fields', () => {
    saveUserData(sample());
    const loaded = loadUserData()!;
    expect(loaded.name).toBe('Alex Rivera');
    expect(loaded.endAge).toBe(90);
    expect(loaded.quote).toBe('Memento mori');
  });

  it('clearUserData removes the entry', () => {
    saveUserData(sample());
    clearUserData();
    expect(loadUserData()).toBeNull();
  });
});

describe('deserialisation is defensive', () => {
  const store = (value: unknown) =>
    localStorage.setItem('yliw-user-data', typeof value === 'string' ? value : JSON.stringify(value));

  it('returns null for malformed JSON rather than throwing', () => {
    store('{not json');
    expect(loadUserData()).toBeNull();
  });

  it.each([
    ['a missing name', { birthDate: '1990-03-12T00:00:00.000Z', endAge: 90 }],
    ['a blank name', { name: '   ', birthDate: '1990-03-12T00:00:00.000Z', endAge: 90 }],
    ['a non-string birthDate', { name: 'A', birthDate: 12345, endAge: 90 }],
    ['an unparseable birthDate', { name: 'A', birthDate: 'never', endAge: 90 }],
    ['endAge of 0', { name: 'A', birthDate: '1990-03-12T00:00:00.000Z', endAge: 0 }],
    ['endAge above 120', { name: 'A', birthDate: '1990-03-12T00:00:00.000Z', endAge: 121 }],
    ['a string endAge', { name: 'A', birthDate: '1990-03-12T00:00:00.000Z', endAge: '90' }],
    ['a null payload', null],
    ['an array payload', []],
  ])('rejects %s', (_label, payload) => {
    store(payload);
    expect(loadUserData()).toBeNull();
  });

  it('accepts a record with no events array', () => {
    store({ name: 'A', birthDate: '1990-03-12T00:00:00.000Z', endAge: 90 });
    expect(loadUserData()?.events).toEqual([]);
  });

  it('defaults a missing quote to an empty string', () => {
    store({ name: 'A', birthDate: '1990-03-12T00:00:00.000Z', endAge: 90 });
    expect(loadUserData()?.quote).toBe('');
  });

  const oneBad = {
    name: 'A', birthDate: '1990-03-12', endAge: 90,
    events: [
      { title: 'Good', startDate: '2008-09-15', endDate: '2008-09-15' },
      { title: 'Broken', startDate: '2008-09-15', endDate: 'nope' },
      null,
    ],
  };

  it('leaves out an unreadable milestone and keeps the original', () => {
    store(oneBad);
    const loaded = loadUserData()!;
    expect(loaded.events.map(e => e.title)).toEqual(['Good']);
    saveUserData(loaded); // the app saves straight after loading
    expect(loadDamagedData()).toEqual({ text: JSON.stringify(oneBad), skipped: ['Broken', 'Untitled'] });
  });

  it('keeps the original when none of it can be read', () => {
    store('{not json');
    expect(loadUserData()).toBeNull();
    saveUserData(sample());
    expect(loadDamagedData()).toEqual({ text: '{not json', skipped: [] });
  });

  it('sets nothing aside when everything can be read', () => {
    saveUserData(sample());
    loadUserData();
    expect(loadDamagedData()).toBeNull();
  });

  it('discards the original for good, without touching a readable calendar', () => {
    store('{not json');
    loadUserData();
    discardDamagedData();
    loadUserData();
    expect(loadDamagedData()).toBeNull();

    store(oneBad);
    saveUserData(loadUserData()!);
    discardDamagedData();
    expect(loadUserData()?.name).toBe('A');
  });

  it('clearing everything clears the original too', () => {
    store(oneBad);
    loadUserData();
    clearUserData();
    expect(loadDamagedData()).toBeNull();
  });

  it('still rejects the whole of a share link when one milestone is malformed', () => {
    expect(deserializeUserData(oneBad)).toBeNull();
  });

  describe('a file or link nobody has checked', () => {
    const base = { name: 'Alex Rivera', birthDate: '1990-03-12', endAge: 90 };
    const event = (over: object = {}) => ({ title: 'First job', startDate: '2012-01-01', endDate: '2013-01-01', ...over });
    const read = (over: object) => parseImport(JSON.stringify({ ...base, ...over }));

    it('gives a repeated id a new one, so editing one milestone leaves the other alone', () => {
      const { userData, skipped } = read({ events: [event({ id: 'a1' }), event({ id: 'a1', title: 'Second job' })] })!;
      const [first, second] = userData.events.map(e => e.id);
      expect(first).toBe('a1');
      expect(second).not.toBe('a1');
      expect(skipped).toEqual([]);
    });

    it('replaces an id holding line breaks, which would end up in exported files', () => {
      const { userData } = read({ events: [event({ id: 'x\r\nSUMMARY:Injected' })] })!;
      expect(userData.events[0].id).toMatch(/^[\w-]+$/);
    });

    it('leaves out a milestone that ends before it starts', () => {
      const { userData, skipped } = read({ events: [event({ title: 'Backwards', startDate: '2012-06-01', endDate: '2010-06-01' }), event()] })!;
      expect(userData.events.map(e => e.title)).toEqual(['First job']);
      expect(skipped).toEqual(['Backwards']);
    });

    it.each([
      ['a birth date that is not a day', { birthDate: '+275760-09-13T00:00:00.000Z' }],
      ['a bare year as a birth date', { birthDate: '1990' }],
      ['a fractional end age', { endAge: 90.5 }],
    ])('rejects %s', (_, over) => {
      expect(read(over)).toBeNull();
    });

    it('does not read a bare number as a milestone date', () => {
      expect(read({ events: [event({ title: 'Five', startDate: '5' })] })!.skipped).toEqual(['Five']);
    });

    it('cuts text to the lengths the forms allow', () => {
      const { userData } = read({
        name: 'N'.repeat(5000), quote: 'Q'.repeat(5000), events: [event({ title: 'T'.repeat(250_000) })],
      })!;
      expect(userData.name).toHaveLength(MAX_NAME_LENGTH);
      expect(userData.quote).toHaveLength(MAX_QUOTE_LENGTH);
      expect(userData.events[0].title).toHaveLength(MAX_TITLE_LENGTH);
    });

    it('stops at the most milestones a calendar holds, and says how many were left out', () => {
      const events = Array.from({ length: MAX_EVENTS + 7 }, (_, i) => event({ id: `e${i}` }));
      const { userData, skipped } = read({ events })!;
      expect(userData.events).toHaveLength(MAX_EVENTS);
      expect(skipped).toEqual(['7 more, past the limit of 1,000']);
      expect(deserializeUserData({ ...base, events })).toBeNull(); // a share link
    });
  });

  it('generates an id for an event that has none', () => {
    store({
      name: 'A', birthDate: '1990-03-12T00:00:00.000Z', endAge: 90,
      events: [{ title: 'ok', startDate: '2008-09-15T00:00:00.000Z', endDate: '2008-09-15T00:00:00.000Z' }],
    });
    expect(loadUserData()!.events[0].id).toBeTruthy();
  });

  it('supplies fallbacks for a missing colour and icon', () => {
    store({
      name: 'A', birthDate: '1990-03-12T00:00:00.000Z', endAge: 90,
      events: [{ title: 'ok', startDate: '2008-09-15T00:00:00.000Z', endDate: '2008-09-15T00:00:00.000Z' }],
    });
    const e = loadUserData()!.events[0];
    expect(e.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(e.icon).toBe('Star');
  });

  it('recomputes week numbers from dates, ignoring what the file claims', () => {
    const birth = '1990-03-12T00:00:00.000Z';
    store({
      name: 'A', birthDate: birth, endAge: 90,
      events: [{
        title: 'ok', startDate: '2008-09-15T00:00:00.000Z', endDate: '2008-09-15T00:00:00.000Z',
        startWeekNumber: 99999, endWeekNumber: 99999,
      }],
    });
    const loaded = loadUserData()!;
    const expected = calculateWeekNumber(loaded.birthDate, loaded.events[0].startDate);
    expect(loaded.events[0].startWeekNumber).toBe(expected);
    expect(loaded.events[0].startWeekNumber).not.toBe(99999);
  });
});

describe('export / import', () => {
  it('exports JSON that imports back to equivalent data', () => {
    const { userData, skipped } = parseImport(exportUserData(sample()))!;
    expect(userData.name).toBe('Alex Rivera');
    expect(formatDateForInput(userData.events[0].startDate)).toBe('2008-09-15');
    expect(skipped).toEqual([]);
    expect(userData.notes).toEqual({ '2019-06-17': 'Rained all day' });
  });

  it('saves nothing by itself, so the app can ask first', () => {
    saveUserData(sample());
    expect(parseImport(exportUserData({ ...sample(), name: 'Someone else' }))).not.toBeNull();
    expect(loadUserData()?.name).toBe('Alex Rivera');
  });

  it('returns null for a file that is not a calendar', () => {
    expect(parseImport('{"garbage":true}')).toBeNull();
    expect(parseImport('not json at all')).toBeNull();
  });

  it('carries the wallpaper keys in the backup file, and nowhere else', () => {
    const keys = { secret: 'S'.repeat(32), editKey: 'E'.repeat(43) };
    const file = exportUserData(sample(), keys);
    expect(parseImport(file)!.wallpaper).toEqual(keys);
    expect(parseImport(exportUserData(sample()))!.wallpaper).toBeNull();
    expect(parseImport(exportUserData(sample(), null))!.wallpaper).toBeNull();
    expect(exportUserData(sample())).not.toContain('wallpaper');
    // Keys that are not keys are dropped, and the calendar still imports.
    const bad = JSON.stringify({ ...JSON.parse(file), wallpaper: { secret: 'short', editKey: '../x' } });
    expect(parseImport(bad)).toMatchObject({ wallpaper: null, skipped: [] });
    // The stored calendar never holds them.
    saveUserData(sample());
    expect(localStorage.getItem('yliw-user-data')).not.toContain('secret');
  });
});

describe('when the browser refuses to save', () => {
  it('reports it rather than throwing', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    expect(saveUserData(sample())).toBe(false);
  });
});

describe('colour validation', () => {
  const withColor = (color: unknown) => {
    localStorage.setItem('yliw-user-data', JSON.stringify({
      name: 'A', birthDate: '1990-03-12T00:00:00.000Z', endAge: 90,
      events: [{ title: 't', startDate: '2008-09-15T00:00:00.000Z', endDate: '2008-09-15T00:00:00.000Z', color }],
    }));
    return loadUserData()!.events[0].color;
  };

  it.each(['#abc', '#aabbcc', '#AABBCC', '#aabbccdd'])('keeps hex colour %s', c => {
    expect(withColor(c)).toBe(c);
  });

  it.each([
    '"/><script>alert(1)</script>',
    'red',
    'url(javascript:alert(1))',
    '#gggggg',
    '#12345',
    123,
  ])('replaces unsafe colour %o with the default', c => {
    expect(withColor(c)).toBe('#b4471f');
  });
});

describe('dates are calendar days, whatever the timezone', () => {
  const originalTz = process.env.TZ;
  const inTimezone = <T>(tz: string, run: () => T): T => {
    process.env.TZ = tz;
    try {
      return run();
    } finally {
      process.env.TZ = originalTz;
    }
  };
  /** Load a stored birth date and read it back as a day, in the current timezone. */
  const birthOf = (birthDate: string) => {
    localStorage.setItem('yliw-user-data', JSON.stringify({ name: 'A', birthDate, endAge: 90 }));
    return formatDateForInput(loadUserData()!.birthDate);
  };

  it('stores YYYY-MM-DD rather than a UTC instant', () => {
    saveUserData(sample());
    const raw = JSON.parse(localStorage.getItem('yliw-user-data')!);
    expect(raw.birthDate).toBe('1990-03-12');
    expect(raw.events[0]).toMatchObject({ startDate: '2008-09-15', endDate: '2012-06-10' });
  });

  it('exports YYYY-MM-DD too', () => {
    expect(JSON.parse(exportUserData(sample())).birthDate).toBe('1990-03-12');
  });

  it('reads a hand-edited YYYY-MM-DD as that day, even west of UTC', () => {
    inTimezone('America/New_York', () => {
      expect(birthOf('1990-05-10')).toBe('1990-05-10');
    });
  });

  it('rejects a YYYY-MM-DD that does not exist', () => {
    localStorage.setItem('yliw-user-data', JSON.stringify({ name: 'A', birthDate: '2021-02-29', endAge: 90 }));
    expect(loadUserData()).toBeNull();
  });

  // Older versions stored local midnight as a UTC instant. 10 May 1990 written
  // in Sydney (UTC+10) is 9 May 14:00 UTC; written in New York (UTC−4), 10 May 04:00 UTC.
  it.each([
    ['Australia/Sydney', '1990-05-09T14:00:00.000Z', 'Australia/Sydney'],
    ['Australia/Sydney', '1990-05-09T14:00:00.000Z', 'America/New_York'],
    ['America/New_York', '1990-05-10T04:00:00.000Z', 'Australia/Sydney'],
    ['Asia/Kolkata', '1990-05-09T18:30:00.000Z', 'Europe/London'],
    ['UTC', '1990-05-10T00:00:00.000Z', 'Pacific/Honolulu'],
  ])('reads a legacy date written in %s (%s) as the same day in %s', (_writer, instant, reader) => {
    inTimezone(reader, () => {
      expect(birthOf(instant)).toBe('1990-05-10');
    });
  });

  it('round-trips an export from one timezone into another', () => {
    const json = inTimezone('Australia/Sydney', () => exportUserData(sample()));
    inTimezone('America/Los_Angeles', () => {
      const imported = parseImport(json)!.userData;
      expect(formatDateForInput(imported.birthDate)).toBe('1990-03-12');
      expect(formatDateForInput(imported.events[0].startDate)).toBe('2008-09-15');
    });
  });
});
