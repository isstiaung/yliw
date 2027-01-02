import { describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { generateWeekData, mapDateRangeToWeeks, parseLocalDate, resolveOngoing } from '@/utils/dateCalculations';
import type { LifeEvent } from '@/types';
import { DEFAULT_COLOURS, packWallpaperData, toHex6, unpackWallpaperData, WallpaperData, wallpaperDataFrom } from './data';
import { layoutWallpaper, placeOf, weekAt } from './layout';
import { drawWallpaper, fits, paintWeeks, wallpaperRows } from './picture';
import { SEGMENT } from './png';
import { optionsQuery, parseOptions, pictureRequest, POSITIONS, todayIn, WallpaperOptions } from './options';

const TODAY = parseLocalDate('2026-09-30');

const ALEX: WallpaperData = {
  birthDate: '1990-03-12',
  endAge: 90,
  colours: DEFAULT_COLOURS,
  events: [
    { start: '2008-09-15', end: '2012-06-10', colour: '#33718f', ongoing: false },
    { start: '2018-01-08', end: '2021-11-26', colour: '#c05a2e', ongoing: false },
    { start: '2019-06-17', end: '2019-06-23', colour: '#a63d2f', ongoing: false },
  ],
};

/** Pixels of a PNG from drawWallpaper, as palette indexes, and the palette as hex. */
function read(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  let at = 8;
  const chunks: Record<string, Uint8Array> = {};
  while (at < png.length) {
    const length = view.getUint32(at);
    chunks[String.fromCharCode(...png.subarray(at + 4, at + 8))] = png.subarray(at + 8, at + 8 + length);
    at += 12 + length;
  }
  const raw = inflateSync(chunks.IDAT);
  const palette = Array.from({ length: chunks.PLTE.length / 3 }, (_, i) =>
    `#${[...chunks.PLTE.subarray(i * 3, i * 3 + 3)].map(c => c.toString(16).padStart(2, '0')).join('')}`
  );
  const colourAt = (x: number, y: number) => palette[raw[y * (width + 1) + 1 + x]];
  return { width, height, colourAt, raw };
}

const OPTIONS: WallpaperOptions = { width: 1179, height: 2556, target: 'lock', at: 'center', zoom: 100 };

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('layoutWallpaper', () => {
  const screens: Array<[number, number]> = [
    [750, 1334], [1080, 2340], [1179, 2556], [1320, 2868], [1440, 3120], [720, 1600], [1812, 2176], [1640, 2360],
    [2752, 2064], [1440, 2560], [2560, 1664], [3024, 1964], [1920, 1080], [5120, 2880], [3440, 1440], [1366, 768], [320, 480],
  ];

  it('keeps the chart inside the free space, centred and flush where asked, on every screen', () => {
    let checked = 0;
    for (const [width, height] of screens) for (const years of [1, 50, 90, 120]) for (const target of ['lock', 'desktop'] as const)
      for (const ax of [0, 0.5, 1]) for (const ay of [0, 0.5, 1]) for (const scale of [0.4, 0.7, 1]) {
        const L = layoutWallpaper({ width, height, years, target, ax, ay, scale });
        if (!L) continue;
        checked++;
        const tag = `${width}x${height} ${years}y ${target} ${ax},${ay} ${scale}`;
        expect(Number.isInteger(L.pitch) && L.cell >= 1 && L.cell + L.gap === L.pitch, tag).toBe(true);
        expect(L.x >= L.free.left && L.y >= L.free.top && L.x + L.chartWidth <= L.free.right && L.y + L.chartHeight <= L.free.bottom, tag).toBe(true);
        const left = L.x - L.free.left, right = L.free.right - L.x - L.chartWidth;
        const above = L.y - L.free.top, below = L.free.bottom - L.y - L.chartHeight;
        if (ax === 0.5) {
          expect(Math.abs(left - right), tag).toBeLessThanOrEqual(1);
          expect(Math.abs(L.x - (width - L.x - L.chartWidth)), tag).toBeLessThanOrEqual(1); // and on the picture itself
        }
        if (ay === 0.5) expect(Math.abs(above - below), tag).toBeLessThanOrEqual(1);
        if (ax === 0) expect(left, tag).toBe(0);
        if (ax === 1) expect(right, tag).toBe(0);
        if (ay === 0) expect(above, tag).toBe(0);
        if (ay === 1) expect(below, tag).toBe(0);
      }
    expect(checked).toBeGreaterThan(3000);
  });

  it('runs the years down an upright picture and across a wide one', () => {
    const upright = layoutWallpaper({ width: 1179, height: 2556, years: 90, target: 'lock', ax: 0.5, ay: 0.5, scale: 1 })!;
    const wide = layoutWallpaper({ width: 3024, height: 1964, years: 90, target: 'desktop', ax: 0.5, ay: 0.5, scale: 1 })!;
    expect([upright.columns, upright.rows, wide.columns, wide.rows]).toEqual([52, 90, 90, 52]);
    expect(placeOf(upright, 53)).toEqual([1, 1]);
    expect(placeOf(wide, 53)).toEqual([1, 1]);
    expect(placeOf(upright, 60)).toEqual([8, 1]);
    expect(placeOf(wide, 60)).toEqual([1, 8]);
    for (const L of [upright, wide]) for (const week of [0, 51, 52, 4679]) expect(weekAt(L, ...placeOf(L, week))).toBe(week);
  });

  it('says so when the picture cannot hold the calendar', () => {
    expect(layoutWallpaper({ width: 320, height: 320, years: 120, target: 'lock', ax: 0.5, ay: 0.5, scale: 1 })).toBeNull();
    expect(layoutWallpaper({ width: 320, height: 480, years: 120, target: 'lock', ax: 0.5, ay: 0.5, scale: 1 })).not.toBeNull();
  });

  it('clamps a scale and a position outside their range', () => {
    const base = { width: 1179, height: 2556, years: 90, target: 'lock' as const };
    expect(layoutWallpaper({ ...base, ax: -3, ay: 9, scale: 0.01 })).toEqual(layoutWallpaper({ ...base, ax: 0, ay: 1, scale: 0.4 }));
    expect(layoutWallpaper({ ...base, ax: 0.5, ay: 0.5, scale: 7 })).toEqual(layoutWallpaper({ ...base, ax: 0.5, ay: 0.5, scale: 1 }));
  });
});

describe('wallpaper data', () => {
  it('holds dates and colours, and nothing that names anyone', () => {
    const calendar = {
      name: 'Alex Rivera', quote: 'Memento mori', notes: { '2020-01-01': 'a secret' },
      birthDate: parseLocalDate('1990-03-12'), endAge: 90,
      events: [{ id: 'x', title: 'Wedding', icon: 'Marriage', category: 'love', startDate: parseLocalDate('2019-06-17'), endDate: parseLocalDate('2019-06-23'), color: '#A63D2F' }],
    };
    const packed = packWallpaperData(wallpaperDataFrom(calendar, { paper: '#fff', future: 'not a colour' }));
    expect(packed).toBe('{"v":1,"b":"1990-03-12","a":90,"p":["#ffffff","#eadfc6","#2c2317","#b5501d"],"e":[["2019-06-17","2019-06-23","#a63d2f",0]]}');
    for (const secret of ['Alex', 'Rivera', 'Memento', 'secret', 'Wedding', 'Marriage', 'love']) expect(packed).not.toContain(secret);
  });

  it('is the same from one day to the next while a milestone is ongoing', () => {
    const on = (today: string) => packWallpaperData(wallpaperDataFrom({
      birthDate: parseLocalDate('1990-03-12'), endAge: 90,
      events: [{ startDate: parseLocalDate('2024-01-01'), endDate: parseLocalDate(today), color: '#123456', ongoing: true }],
    }, {}));
    expect(on('2026-09-30')).toBe(on('2026-10-01'));
    expect(on('2026-09-30')).toContain('["2024-01-01","2024-01-01","#123456",1]');
  });

  it('round-trips', () => {
    expect(unpackWallpaperData(packWallpaperData(ALEX))).toEqual(ALEX);
  });

  it('normalises colours', () => {
    expect([toHex6('#ABC'), toHex6('#abcd'), toHex6('#A1B2C3'), toHex6('#a1b2c3ff'), toHex6(' #fff ')]).toEqual(['#aabbcc', '#aabbcc', '#a1b2c3', '#a1b2c3', '#ffffff']);
    expect([toHex6('red'), toHex6('#12345'), toHex6('#gggggg'), toHex6(7), toHex6('rgb(1,2,3)')]).toEqual([null, null, null, null, null]);
  });

  it('refuses anything that is not exactly wallpaper data', () => {
    const good = JSON.parse(packWallpaperData(ALEX));
    const bad = (change: (d: Record<string, unknown>) => void) => {
      const copy = JSON.parse(JSON.stringify(good));
      change(copy);
      return unpackWallpaperData(JSON.stringify(copy));
    };
    expect(unpackWallpaperData(JSON.stringify(good))).not.toBeNull();
    expect(unpackWallpaperData('not json')).toBeNull();
    expect(unpackWallpaperData('null')).toBeNull();
    expect(unpackWallpaperData('[]')).toBeNull();
    expect(bad(d => { d.v = 2; })).toBeNull();
    expect(bad(d => { d.b = '1990-02-31'; })).toBeNull();
    expect(bad(d => { d.b = '0090-03-12'; })).toBeNull();
    expect(bad(d => { d.b = 19900312; })).toBeNull();
    expect(bad(d => { d.a = 0; })).toBeNull();
    expect(bad(d => { d.a = 121; })).toBeNull();
    expect(bad(d => { d.a = 90.5; })).toBeNull();
    expect(bad(d => { d.a = '90'; })).toBeNull();
    expect(bad(d => { d.p = ['#fff', '#eadfc6', '#2c2317', '#b5501d']; })).toBeNull();
    expect(bad(d => { (d.p as string[]).push('#000000'); })).toBeNull();
    expect(bad(d => { (d.p as string[])[0] = '#F7F0E1'; })).toBeNull();
    expect(bad(d => { d.e = 'none'; })).toBeNull();
    expect(bad(d => { d.e = Array.from({ length: 1001 }, () => ['2000-01-01', '2000-01-02', '#000000', 0]); })).toBeNull();
    expect(bad(d => { (d.e as unknown[])[0] = ['2012-06-10', '2008-09-15', '#33718f', 0]; })).toBeNull();
    expect(bad(d => { (d.e as unknown[])[0] = ['2008-09-15', '2012-06-10', 'url(x)', 0]; })).toBeNull();
    expect(bad(d => { (d.e as unknown[])[0] = ['2008-09-15', '2012-06-10', '#33718f', true]; })).toBeNull();
    expect(bad(d => { (d.e as unknown[])[0] = ['2008-09-15', '2012-06-10', '#33718f']; })).toBeNull();
    expect(bad(d => { (d.e as unknown[])[0] = { start: '2008-09-15' }; })).toBeNull();
  });
});

describe('paintWeeks', () => {
  it('agrees with the calendar on every week, for random calendars', () => {
    const next = random(4680);
    const day = (from: number, span: number) => {
      const date = new Date(from, 0, 1 + Math.floor(next() * span));
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };
    for (let round = 0; round < 60; round++) {
      const birthDate = day(1930, 365 * 95); // some not yet born
      const endAge = 1 + Math.floor(next() * 120);
      const colours = ['#111111', '#222222', '#333333', '#444444', '#555555'];
      const events = Array.from({ length: Math.floor(next() * 40) }, () => {
        const start = day(1925, 365 * 130);
        const length = next() < 0.3 ? 0 : Math.floor(next() * (next() < 0.5 ? 40 : 9000));
        const startDate = parseLocalDate(start);
        const end = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + length);
        return { start, end: `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`, colour: colours[Math.floor(next() * colours.length)], ongoing: next() < 0.15 };
      });
      const data: WallpaperData = { birthDate, endAge, colours: DEFAULT_COLOURS, events };

      const birth = parseLocalDate(birthDate);
      const lifeEvents: LifeEvent[] = events.map((event, i) => {
        const startDate = parseLocalDate(event.start);
        const endDate = parseLocalDate(event.end);
        const { startWeek, endWeek } = mapDateRangeToWeeks(birth, startDate, endDate);
        return { id: String(i), title: '', icon: '', startDate, endDate, ongoing: event.ongoing, color: event.colour, startWeekNumber: startWeek, endWeekNumber: endWeek };
      });
      const expected = generateWeekData(birth, endAge, resolveOngoing(birth, lifeEvents, TODAY), TODAY).map(week =>
        week.event ? week.event.color : week.isCurrent ? DEFAULT_COLOURS.current : week.isPast ? DEFAULT_COLOURS.past : DEFAULT_COLOURS.future
      );

      const painted = paintWeeks(data, TODAY);
      const hex = (index: number) => `#${painted.palette[index].map(c => c.toString(16).padStart(2, '0')).join('')}`;
      expect([...painted.cells].map(hex), `round ${round}`).toEqual(expected);
      const thisWeek = generateWeekData(birth, endAge, [], TODAY).findIndex(week => week.isCurrent);
      expect(painted.current, `round ${round}`).toBe(thisWeek);
    }
  });

  it('stays quick on the largest data anyone could store', () => {
    const events = Array.from({ length: 1000 }, (_, i) => ({ start: '1900-01-01', end: '2200-01-01', colour: `#${(i * 4099).toString(16).padStart(6, '0').slice(0, 6)}`, ongoing: i % 2 === 0 }));
    const data: WallpaperData = { birthDate: '1950-06-01', endAge: 120, colours: DEFAULT_COLOURS, events };
    const started = performance.now();
    const painted = paintWeeks(data, TODAY);
    expect(performance.now() - started).toBeLessThan(250);
    expect(painted.cells.length).toBe(6240);
  });

  it('settles for the nearest colour once the palette is full', () => {
    const events = Array.from({ length: 400 }, (_, i) => {
      const year = 1991 + Math.floor(i / 12), month = String((i % 12) + 1).padStart(2, '0');
      return { start: `${year}-${month}-01`, end: `${year}-${month}-20`, colour: `#${(i * 40000 + 255).toString(16).padStart(6, '0')}`, ongoing: false };
    });
    const painted = paintWeeks({ ...ALEX, events }, TODAY);
    expect(painted.palette.length).toBe(256);
    expect(Math.max(...painted.cells)).toBeLessThan(256);
  });
});

describe('drawWallpaper', () => {
  it('draws each week in its colour, at its place', () => {
    const png = drawWallpaper(ALEX, pictureRequest(OPTIONS), TODAY)!;
    const { width, height, colourAt } = read(png);
    expect([width, height]).toEqual([1179, 2556]);

    const L = layoutWallpaper({ ...pictureRequest(OPTIONS), years: 90 })!;
    const middle = (week: number) => {
      const [column, row] = placeOf(L, week);
      return colourAt(L.x + column * L.pitch + Math.floor(L.cell / 2), L.y + row * L.pitch + Math.floor(L.cell / 2));
    };
    expect(colourAt(0, 0)).toBe('#f7f0e1');
    expect(colourAt(width - 1, height - 1)).toBe('#f7f0e1');
    expect(middle(0)).toBe('#2c2317'); // lived
    expect(middle(4679)).toBe('#eadfc6'); // to come
    expect(middle(mapDateRangeToWeeks(parseLocalDate(ALEX.birthDate), parseLocalDate('2010-01-01'), TODAY).startWeek - 1)).toBe('#33718f');
    // The wedding week sits inside the company years and keeps its own colour.
    const weeks = mapDateRangeToWeeks(parseLocalDate(ALEX.birthDate), parseLocalDate('2019-06-20'), parseLocalDate('2019-08-01'));
    expect(middle(weeks.startWeek - 1)).toBe('#a63d2f');
    expect(middle(weeks.endWeek - 1)).toBe('#c05a2e');
    const thisWeek = mapDateRangeToWeeks(parseLocalDate(ALEX.birthDate), TODAY, TODAY).startWeek - 1;
    expect(middle(thisWeek)).toBe('#b5501d');
    // Gaps between squares are paper.
    expect(colourAt(L.x + L.cell, L.y + 2)).toBe('#f7f0e1');
  });

  it('marks this week with a border in its own colour when a milestone owns it', () => {
    const data: WallpaperData = { ...ALEX, events: [{ start: '2024-01-01', end: '2024-01-01', colour: '#1155aa', ongoing: true }] };
    const { colourAt } = read(drawWallpaper(data, pictureRequest(OPTIONS), TODAY)!);
    const L = layoutWallpaper({ ...pictureRequest(OPTIONS), years: 90 })!;
    const thisWeek = mapDateRangeToWeeks(parseLocalDate(data.birthDate), TODAY, TODAY).startWeek - 1;
    const [column, row] = placeOf(L, thisWeek);
    const x = L.x + column * L.pitch, y = L.y + row * L.pitch;
    expect(colourAt(x + Math.floor(L.cell / 2), y + Math.floor(L.cell / 2))).toBe('#1155aa');
    expect(colourAt(x - 1, y + 3)).toBe('#b5501d');
    expect(colourAt(x + L.cell, y + 3)).toBe('#b5501d');
    expect(colourAt(x + 3, y - 1)).toBe('#b5501d');
    expect(colourAt(x + 3, y + L.cell)).toBe('#b5501d');
    // The week before it is an ordinary square of the milestone's colour, with paper around it.
    expect(colourAt(x - L.pitch + Math.floor(L.cell / 2), y + Math.floor(L.cell / 2))).toBe('#1155aa');
    expect(colourAt(x - L.pitch - 1, y + 3)).toBe('#f7f0e1');
  });

  it('draws every screen size, position and target without error, and the right size', () => {
    const sizes: Array<[number, number]> = [[320, 480], [750, 1334], [1179, 2556], [1812, 2176], [2752, 2064], [3024, 1964], [5120, 2880], [2880, 5120], [3440, 1440]];
    for (const [width, height] of sizes) for (const at of POSITIONS) for (const target of ['lock', 'desktop'] as const) {
      const png = drawWallpaper(ALEX, pictureRequest({ width, height, target, at, zoom: at === 'center' ? 100 : 55 }), TODAY);
      expect(png, `${width}x${height} ${at} ${target}`).not.toBeNull();
      const { width: w, height: h, colourAt } = read(png!);
      expect([w, h]).toEqual([width, height]);
      expect(colourAt(0, 0)).toBe('#f7f0e1');
    }
  });

  it('draws a calendar whose today is before birth or past the end', () => {
    for (const today of ['1980-01-01', '2150-01-01']) {
      expect(drawWallpaper(ALEX, pictureRequest(OPTIONS), parseLocalDate(today))).not.toBeNull();
    }
    const firstDay = read(drawWallpaper({ ...ALEX, events: [] }, pictureRequest(OPTIONS), parseLocalDate('1990-03-12'))!);
    const L = layoutWallpaper({ ...pictureRequest(OPTIONS), years: 90 })!;
    expect(firstDay.colourAt(L.x + 3, L.y + 3)).toBe('#b5501d'); // the halo at the corner stays on the picture
  });

  it('gives null for a picture too small to hold the calendar', () => {
    const small = pictureRequest({ ...OPTIONS, width: 320, height: 320 });
    expect(drawWallpaper({ ...ALEX, endAge: 120 }, small, TODAY)).toBeNull();
    expect(fits({ ...ALEX, endAge: 120 }, small)).toBe(false);
    expect(fits(ALEX, pictureRequest(OPTIONS))).toBe(true);
  });

  it('is, pixel for pixel, what drawing one pixel at a time gives', () => {
    const next = random(20270102);
    const between = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
    const pad = (value: number) => String(value).padStart(2, '0');
    const colour = () => `#${between(0, 0xffffff).toString(16).padStart(6, '0')}`;
    let drawn = 0;
    for (let round = 0; round < 400; round++) {
      const wide = round % 25 === 0;
      const width = wide ? between(1500, 5120) : between(320, 900);
      const height = wide ? between(900, 2880) : between(320, 900);
      const endAge = round % 4 === 0 ? between(1, 6) : between(1, 120);
      const birthYear = between(1930, 2026);
      const date = (from: number, to: number) => `${between(from, to)}-${pad(between(1, 12))}-${pad(between(1, 28))}`;
      const events = Array.from({ length: round % 3 === 0 ? between(0, 150) : between(0, 8) }, () => {
        const start = date(birthYear - 2, birthYear + endAge + 2);
        const end = date(Number(start.slice(0, 4)), Number(start.slice(0, 4)) + between(0, 20));
        return { start, end: end < start ? start : end, colour: colour(), ongoing: between(0, 5) === 0 };
      });
      const data: WallpaperData = { birthDate: date(birthYear, birthYear), endAge, colours: { paper: colour(), future: colour(), past: colour(), current: colour() }, events };
      // One round in five, a today that is off the calendar: no week is marked.
      const today = parseLocalDate(round % 5 === 0 ? date(birthYear - 2, birthYear + endAge + 2) : date(birthYear + 1, birthYear + endAge));
      const request = pictureRequest({ width, height, target: round % 2 ? 'lock' : 'desktop', at: POSITIONS[between(0, POSITIONS.length - 1)], zoom: between(40, 100) });

      const layout = layoutWallpaper({ ...request, years: endAge });
      const png = drawWallpaper(data, request, today);
      expect(png === null, `round ${round}`).toBe(layout === null);
      if (!png || !layout) continue;
      drawn++;

      const { raw } = read(png);
      const { cells, current } = paintWeeks(data, today);
      const { x: left, y: top, pitch, cell, gap, columns, rows } = layout;
      // The rules, stated again rather than borrowed: corners cut from squares big enough to show it,
      // and round this week a border one pixel narrower than the gap, but never less than one.
      const corner = cell >= 12 ? 2 : cell >= 5 ? 1 : 0;
      const border = gap > 2 ? gap - 1 : 1;
      const [todayColumn, todayRow] = current >= 0 ? placeOf(layout, current) : [0, 0];
      const todayX = left + todayColumn * pitch;
      const todayY = top + todayRow * pitch;
      const inside = (value: number, from: number, length: number) => value >= from && value < from + length;

      for (let y = 0; y < height; y++) {
        const gridRow = Math.floor((y - top) / pitch);
        const inCell = y - top - gridRow * pitch;
        const onRow = gridRow >= 0 && gridRow < rows && inCell < cell;
        const cut = Math.max(0, corner - inCell, corner - (cell - 1 - inCell));
        for (let x = 0; x < width; x++) {
          let want = 0;
          const column = Math.floor((x - left) / pitch);
          const across = x - left - column * pitch;
          if (onRow && column >= 0 && column < columns && across >= cut && across < cell - cut) want = cells[weekAt(layout, column, gridRow)];
          if (current >= 0 && inside(x, todayX - border, cell + 2 * border) && inside(y, todayY - border, cell + 2 * border)) want = 3;
          if (current >= 0 && inside(x, todayX, cell) && inside(y, todayY, cell)) want = cells[current];
          if (raw[y * (width + 1) + 1 + x] !== want) throw new Error(`round ${round}: ${width}x${height}, age ${endAge}, at ${x},${y}: ${raw[y * (width + 1) + 1 + x]}, not ${want}`);
        }
      }
    }
    expect(drawn).toBeGreaterThan(300);
  });

  it('does work that grows with the calendar, never with the number of pixels', () => {
    // The hardest calendars to draw: no two neighbouring squares alike.
    // On an upright picture neighbours are weeks; on a wide one they are the same week a year apart.
    const shade = (i: number) => `#${((i * 977) % 250).toString(16).padStart(2, '0')}80${(i % 7).toString(16)}0`;
    const weekly = Array.from({ length: 1000 }, (_, i) => {
      const day = new Date(Date.UTC(1950, 5, 1 + i * 7)).toISOString().slice(0, 10);
      return { start: day, end: day, colour: shade(i), ongoing: false };
    });
    const yearly = Array.from({ length: 120 }, (_, i) => ({ start: `${1950 + i}-06-01`, end: `${1951 + i}-05-31`, colour: shade(i), ongoing: false }));
    const weeks = 120 * 52;

    for (const events of [weekly, yearly]) {
      const data: WallpaperData = { birthDate: '1950-06-01', endAge: 120, colours: DEFAULT_COLOURS, events };
      const sizes: Array<[number, number]> = [[640, 960], [1179, 2556], [2880, 5120], [1280, 720], [2560, 1440], [5120, 2880], [3840, 3840]];
      for (const [width, height] of sizes) for (const zoom of [40, 100]) {
        const picture = wallpaperRows(data, pictureRequest({ width, height, target: 'desktop', at: 'center', zoom }), parseLocalDate('2000-01-01'))!;
        let segments = 0;
        for (const { segments: row } of picture.rows) segments += row!.length / SEGMENT;
        // A square is described at most five times: once for each row of its cut corners, and once for its middle.
        expect(segments, `${width}x${height} at ${zoom}`).toBeLessThan(weeks * 5 + 2000);
        expect(picture.rows.length, `${width}x${height} at ${zoom}`).toBeLessThan(120 * 6 + 20);
      }
    }
    const png = drawWallpaper({ birthDate: '1950-06-01', endAge: 120, colours: DEFAULT_COLOURS, events: yearly }, pictureRequest({ width: 5120, height: 2880, target: 'desktop', at: 'center', zoom: 100 }), parseLocalDate('2000-01-01'))!;
    expect(png.length).toBeLessThan(400_000);
  });
});

describe('wallpaper address options', () => {
  it('round-trips through an address', () => {
    const query = optionsQuery({ width: 3024, height: 1964, target: 'desktop', at: 'bottom-right', zoom: 65 }, 'America/Argentina/Buenos_Aires');
    expect(query).toBe('size=3024x1964&for=desktop&at=bottom-right&zoom=65&tz=America/Argentina/Buenos_Aires');
    expect(parseOptions(new URLSearchParams(query))).toEqual({
      options: { width: 3024, height: 1964, target: 'desktop', at: 'bottom-right', zoom: 65 },
      timeZone: 'America/Argentina/Buenos_Aires',
    });
  });

  it('fills in what an address leaves out', () => {
    expect(parseOptions(new URLSearchParams('size=1179x2556'))).toEqual({ options: { width: 1179, height: 2556, target: 'lock', at: 'center', zoom: 100 }, timeZone: 'UTC' });
    expect(parseOptions(new URLSearchParams('size=1920x1080'))).toEqual({ options: { width: 1920, height: 1080, target: 'desktop', at: 'center', zoom: 70 }, timeZone: 'UTC' });
  });

  it('refuses what it cannot draw', () => {
    const problem = (query: string) => 'problem' in parseOptions(new URLSearchParams(query));
    for (const query of [
      '', 'size=', 'size=1179', 'size=1179x', 'size=x2556', 'size=1179x2556x3', 'size=-1179x2556', 'size=1e3x2556', 'size=1179.5x2556',
      'size=319x480', 'size=480x319', 'size=5121x2880', 'size=5120x2881', 'size=99999x99999', 'size=0x0',
      'size=1179x2556&for=watch', 'size=1179x2556&at=middle', 'size=1179x2556&zoom=39', 'size=1179x2556&zoom=101', 'size=1179x2556&zoom=7e1',
      'size=1179x2556&zoom=', 'size=1179x2556&tz=Mars/Olympus', 'size=1179x2556&tz=' + 'a'.repeat(65), 'size=1179x2556&tz=',
    ]) expect(problem(query), query).toBe(true);
    for (const query of ['size=320x480', 'size=5120x2880', 'size=2880x5120', 'size=1179x2556&zoom=40', 'size=1179x2556&tz=Asia/Kolkata', 'size=1179x2556&tz=Pacific/Kiritimati'])
      expect(problem(query), query).toBe(false);
  });

  it('knows what day it is somewhere else', () => {
    const instant = new Date('2026-12-31T23:30:00Z');
    const day = (zone: string) => { const d = todayIn(zone, instant); return [d.getFullYear(), d.getMonth() + 1, d.getDate()]; };
    expect(day('UTC')).toEqual([2026, 12, 31]);
    expect(day('Asia/Kolkata')).toEqual([2027, 1, 1]);
    expect(day('Pacific/Kiritimati')).toEqual([2027, 1, 1]);
    expect(day('America/Los_Angeles')).toEqual([2026, 12, 31]);
    expect(day('Pacific/Pago_Pago')).toEqual([2026, 12, 31]);
  });
});
