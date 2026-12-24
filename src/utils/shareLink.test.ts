import { describe, it, expect } from 'vitest';
import {
  encodeShareFragment, decodeShareFragment, parseFragment, toBase64Url, fromBase64Url, toPayload, ShareLinkError,
} from './shareLink';
import { parseLocalDate, formatDateForInput } from './dateCalculations';
import { deserializeUserData } from './localStorage';
import { UserData } from '@/types';

const user = (): UserData => ({
  name: 'Alex Rivera',
  birthDate: parseLocalDate('1990-03-12'),
  endAge: 90,
  quote: 'Memento mori',
  notes: { '2019-06-17': 'Rained all day' },
  events: [
    ['University', '2008-09-15', '2012-06-10', '#33718f', 'Graduation'],
    ['Wedding', '2019-06-17', '2019-06-23', '#a63d2f', 'Marriage'],
    ['日本への旅 🎌', '2022-04-02', '2022-04-16', '#8a9042', 'Plane'],
  ].map(([title, s, e, color, icon], i) => ({
    id: `e${i}`, title, color, icon,
    startDate: parseLocalDate(s), endDate: parseLocalDate(e), startWeekNumber: 0, endWeekNumber: 0,
  })),
});

const roundTrip = async (passphrase?: string, decodeWith = passphrase) => {
  const fragment = await encodeShareFragment(user(), passphrase);
  return decodeShareFragment(parseFragment('#' + fragment)!, decodeWith);
};

const summary = (u: UserData) => ({
  name: u.name, birth: formatDateForInput(u.birthDate), endAge: u.endAge, quote: u.quote,
  events: u.events.map(e => [e.title, formatDateForInput(e.startDate), formatDateForInput(e.endDate), e.color, e.icon]),
});

describe('base64url', () => {
  it('round-trips every byte value and emits only URL-safe characters', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    const text = toBase64Url(bytes);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Array.from(fromBase64Url(text))).toEqual(Array.from(bytes));
  });

  it('rejects characters outside the alphabet', () => {
    expect(() => fromBase64Url('abc+/=')).toThrow(ShareLinkError);
  });
});

describe('plain links', () => {
  it('round-trip the whole calendar, including non-Latin titles', async () => {
    expect(summary(await roundTrip())).toEqual(summary(user()));
  });

  it('use the s= prefix and stay URL-safe', async () => {
    const fragment = await encodeShareFragment(user());
    expect(fragment).toMatch(/^s=[A-Za-z0-9_-]+$/);
  });

  it('are compact enough to paste into a chat', async () => {
    const fragment = await encodeShareFragment(user());
    expect(fragment.length).toBeLessThan(400);
  });

  it('are readable by anyone, which is why the UI says so', async () => {
    const fragment = await encodeShareFragment(user());
    // No passphrase required — this documents the trade-off, not a bug.
    const decoded = await decodeShareFragment(parseFragment('#' + fragment)!);
    expect(decoded.name).toBe('Alex Rivera');
  });
});

describe('encrypted links', () => {
  it('round-trip with the right passphrase', async () => {
    expect(summary(await roundTrip('correct horse battery staple'))).toEqual(summary(user()));
  });

  it('use the e= prefix and contain no readable data', async () => {
    const fragment = await encodeShareFragment(user(), 'pw');
    expect(fragment.startsWith('e=')).toBe(true);
    const raw = new TextDecoder('utf-8', { fatal: false }).decode(fromBase64Url(fragment.slice(2)));
    expect(raw).not.toContain('Alex');
  });

  it('are salted: the same calendar and passphrase give different links', async () => {
    const a = await encodeShareFragment(user(), 'pw');
    const b = await encodeShareFragment(user(), 'pw');
    expect(a).not.toBe(b);
  });

  it('refuse a wrong passphrase', async () => {
    await expect(roundTrip('right', 'wrong')).rejects.toThrow(/Wrong passphrase/);
  });

  it('ask for a passphrase rather than failing obscurely', async () => {
    const fragment = await encodeShareFragment(user(), 'pw');
    await expect(decodeShareFragment(parseFragment('#' + fragment)!)).rejects.toThrow(/protected/);
  });

  it('detect tampering (AES-GCM is authenticated)', async () => {
    const fragment = await encodeShareFragment(user(), 'pw');
    const bytes = fromBase64Url(fragment.slice(2));
    bytes[bytes.length - 1] ^= 1;
    const tampered = { kind: 'encrypted' as const, data: toBase64Url(bytes) };
    await expect(decodeShareFragment(tampered, 'pw')).rejects.toThrow(ShareLinkError);
  });
});

describe('hostile or broken links', () => {
  it('ignores fragments that are not share links', () => {
    expect(parseFragment('')).toBeNull();
    expect(parseFragment('#top')).toBeNull();
  });

  it('reports damaged data as a ShareLinkError, never a raw exception', async () => {
    for (const data of ['', 'AAAA', 'not-deflate-data-at-all']) {
      await expect(decodeShareFragment({ kind: 'plain', data })).rejects.toThrow(ShareLinkError);
    }
  });

  it('refuses a decompression bomb', async () => {
    const huge = new Uint8Array(4 * 1024 * 1024).fill(32); // 4MB of spaces
    const reader = new Blob([huge]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const bomb = new Uint8Array(await new Response(reader).arrayBuffer());
    expect(bomb.length).toBeLessThan(10_000); // tiny link, huge payload
    await expect(decodeShareFragment({ kind: 'plain', data: toBase64Url(bomb) })).rejects.toThrow(/too large/);
  });

  it('runs shared data through import validation, so hostile colours are replaced', async () => {
    const evil = user();
    evil.events[0].color = '"/><script>alert(1)</script>';
    const decoded = await decodeShareFragment(parseFragment('#' + (await encodeShareFragment(evil)))!);
    expect(decoded.events[0].color).toBe('#b4471f');
  });

  it('rejects a payload from an unknown version', async () => {
    const json = new TextEncoder().encode(JSON.stringify({ v: 99 }));
    const reader = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const data = toBase64Url(new Uint8Array(await new Response(reader).arrayBuffer()));
    await expect(decodeShareFragment({ kind: 'plain', data })).rejects.toThrow(/different version/);
  });
});

describe('ids for shared milestones', () => {
  const idsFor = async (u: UserData) =>
    (await decodeShareFragment(parseFragment('#' + (await encodeShareFragment(u)))!)).events.map(e => e.id);

  it('differ between two people\'s calendars, so their ICS UIDs never collide', async () => {
    const mine = await idsFor(user());
    const theirs = await idsFor({ ...user(), name: 'Sam Okafor', birthDate: parseLocalDate('1985-01-01') });
    expect(mine.filter(id => theirs.includes(id))).toEqual([]);
  });

  it('stay the same when the same calendar is shared again, even with a milestone added', async () => {
    const before = await idsFor(user());
    const grown = user();
    grown.events.unshift({ ...grown.events[0], id: 'new', title: 'Moved to Lisbon' });
    const after = await idsFor(grown);
    expect(after.slice(1)).toEqual(before);
  });

  it('stay unique when two milestones are identical', async () => {
    const twins = user();
    twins.events.push({ ...twins.events[0] });
    const ids = await idsFor(twins);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('dates in links', () => {
  it('are read as the same calendar day in any timezone', async () => {
    const fragment = await encodeShareFragment(user());
    const original = process.env.TZ;
    try {
      for (const tz of ['Pacific/Honolulu', 'Asia/Tokyo']) {
        process.env.TZ = tz;
        const decoded = await decodeShareFragment(parseFragment('#' + fragment)!);
        expect(formatDateForInput(decoded.birthDate)).toBe('1990-03-12');
      }
    } finally {
      process.env.TZ = original;
    }
  });
});

describe('ongoing milestones in links', () => {
  const share = async (end: string) => {
    const user = deserializeUserData({
      name: 'A', birthDate: '1990-03-12', endAge: 90,
      events: [{ title: 'Job', startDate: '2020-01-01', endDate: end, ongoing: true, color: '#33718f', icon: 'Star' }],
    })!;
    return (await decodeShareFragment(parseFragment(await encodeShareFragment(user))!)).events[0];
  };

  it('stay ongoing, with an id that does not change from day to day', async () => {
    const [monday, tuesday] = [await share('2026-09-28'), await share('2026-09-29')];
    expect(monday.ongoing).toBe(true);
    expect(tuesday.id).toBe(monday.id);
  });
});

describe('week notes in links', () => {
  const open = async (includeNotes?: boolean) =>
    decodeShareFragment(parseFragment(await encodeShareFragment(user(), undefined, { includeNotes }))!);

  it('are left out unless asked for', async () => {
    expect((await open()).notes).toEqual({});
    expect((await open(true)).notes).toEqual(user().notes);
  });

  it('refuse to make a link too large for anyone to open', async () => {
    const notes = Object.fromEntries(
      Array.from({ length: 600 }, (_, i) => [formatDateForInput(new Date(1991, 0, 1 + i * 7)), 'n'.repeat(480)])
    );
    const making = encodeShareFragment({ ...user(), notes }, undefined, { includeNotes: true });
    await expect(making).rejects.toThrow(ShareLinkError);
    await expect(making).rejects.toThrow(/too large to fit in a link/);
    // Without the notes the same calendar still fits.
    await expect(encodeShareFragment({ ...user(), notes })).resolves.toMatch(/^s=/);
  });

  it('leave out a note with no square on the calendar, which the sender cannot see', () => {
    const data = { ...user(), notes: { '1985-01-01': 'Before the birth date', '2019-06-17': 'Rained all day' } };
    expect(toPayload(data, true).w).toEqual({ '2019-06-17': 'Rained all day' });
  });
});

describe('categories in links', () => {
  it('survive, with or without the milestone being ongoing', async () => {
    const data = user();
    data.events[0].category = 'Other';
    data.events[1] = { ...data.events[1], category: 'Work', ongoing: true };
    const { events } = await decodeShareFragment(parseFragment(await encodeShareFragment(data))!);
    expect(events.map(e => [e.category, !!e.ongoing])).toEqual([['Other', false], ['Work', true], [undefined, false]]);
  });
});
