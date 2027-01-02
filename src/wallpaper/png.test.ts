import { describe, expect, it } from 'vitest';
import { inflateSync, crc32 } from 'node:zlib';
import { encodePng, Rgb, RowRun, SEGMENT } from './png';

/** Read a PNG back with Node's own inflate: the decoder is not ours. */
function decode(png: Uint8Array) {
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: Record<string, Uint8Array> = {};
  const order: string[] = [];
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + length);
    expect(view.getUint32(at + 8 + length)).toBe(crc32(png.subarray(at + 4, at + 8 + length)));
    chunks[type] = data;
    order.push(type);
    at += 12 + length;
  }
  expect(order).toEqual(['IHDR', 'PLTE', 'IDAT', 'IEND']);
  const header = new DataView(chunks.IHDR.buffer, chunks.IHDR.byteOffset, 13);
  const width = header.getUint32(0);
  const height = header.getUint32(4);
  expect([...chunks.IHDR.subarray(8)]).toEqual([8, 3, 0, 0, 0]);
  const raw = inflateSync(chunks.IDAT); // checks the Adler-32 too
  expect(raw.length).toBe((width + 1) * height);
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    expect(raw[y * (width + 1)]).toBe(0);
    pixels.set(raw.subarray(y * (width + 1) + 1, (y + 1) * (width + 1)), y * width);
  }
  return { width, height, pixels, palette: [...chunks.PLTE] };
}

const expand = (width: number, rows: RowRun[]): Uint8Array => {
  const height = rows.reduce((n, r) => n + r.repeat, 0);
  const pixels = new Uint8Array(width * height);
  let y = 0;
  for (const { row, repeat } of rows) for (let n = 0; n < repeat; n++) pixels.set(row!, y++ * width);
  return pixels;
};

/** toEqual walks typed arrays a value at a time, which takes seconds on millions of pixels. */
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a.buffer, a.byteOffset, a.length).equals(b);

const PALETTE: Rgb[] = [[247, 240, 225], [44, 35, 23], [181, 80, 29], [0, 0, 0]];

/** A small generator with a seed, so a failure can be run again. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('encodePng', () => {
  it('writes a one-pixel picture', () => {
    const { width, height, pixels, palette } = decode(encodePng(1, 1, PALETTE, [{ row: Uint8Array.of(2), repeat: 1 }]));
    expect([width, height, [...pixels]]).toEqual([1, 1, [2]]);
    expect(palette.slice(6, 9)).toEqual([181, 80, 29]);
  });

  it('reads back every pixel of rows that repeat', () => {
    const row = (fill: number, width: number) => new Uint8Array(width).fill(fill);
    const striped = Uint8Array.from({ length: 300 }, (_, x) => (x % 7 < 5 ? 1 : 0));
    const rows: RowRun[] = [
      { row: row(0, 300), repeat: 40 },
      { row: striped, repeat: 5 },
      { row: row(0, 300), repeat: 2 },
      { row: striped, repeat: 1 },
      { row: row(3, 300), repeat: 700 },
    ];
    const decoded = decode(encodePng(300, 748, PALETTE, rows));
    expect(same(decoded.pixels, expand(300, rows))).toBe(true);
  });

  it('handles every awkward length: tails of 1 and 2, and matches at the 258 limit', () => {
    for (const width of [1, 2, 3, 4, 5, 256, 257, 258, 259, 260, 261, 262, 515, 516, 517, 518, 519, 520]) {
      for (const repeat of [1, 2, 3, 4]) {
        const rows: RowRun[] = [
          { row: new Uint8Array(width).fill(1), repeat },
          { row: Uint8Array.from({ length: width }, (_, x) => x % 3), repeat },
        ];
        const decoded = decode(encodePng(width, repeat * 2, PALETTE, rows));
        expect(same(decoded.pixels, expand(width, rows)), `width ${width}, repeat ${repeat}`).toBe(true);
      }
    }
  });

  it('reads back random pictures', () => {
    const next = random(20270102);
    for (let round = 0; round < 150; round++) {
      const width = 1 + Math.floor(next() * 700);
      const rows: RowRun[] = [];
      for (let n = 1 + Math.floor(next() * 12); n > 0; n--) {
        const row = new Uint8Array(width);
        for (let x = 0; x < width; ) {
          const run = 1 + Math.floor(next() * (next() < 0.3 ? 600 : 6));
          row.fill(Math.floor(next() * 256), x, x + run);
          x += run;
        }
        rows.push({ row, repeat: 1 + Math.floor(next() * (next() < 0.2 ? 400 : 4)) });
      }
      const palette: Rgb[] = Array.from({ length: 256 }, (_, i) => [i, 255 - i, i ^ 85]);
      const height = rows.reduce((n, r) => n + r.repeat, 0);
      expect(same(decode(encodePng(width, height, palette, rows)).pixels, expand(width, rows)), `round ${round}`).toBe(true);
    }
  });

  it('takes a row as stretches of a repeated pair, and writes the same pixels', () => {
    const next = random(5120);
    for (let round = 0; round < 300; round++) {
      const rows: RowRun[] = [];
      const pixelRows: RowRun[] = [];
      let width = 0;
      for (let n = 1 + Math.floor(next() * 8); n > 0; n--) {
        // Each row is cut differently, but they all come to the same width.
        const segments: number[] = [];
        const pixels: number[] = [];
        const target = width || 1 + Math.floor(next() * (next() < 0.2 ? 6000 : 400));
        while (pixels.length < target) {
          const left = target - pixels.length;
          const value = Math.floor(next() * 4);
          const second = Math.floor(next() * 4);
          const count = 1 + Math.floor(next() * Math.min(left, next() < 0.5 ? 3 : 60));
          const secondCount = Math.min(left - count, Math.floor(next() * (next() < 0.5 ? 3 : 20)));
          const times = 1 + Math.floor(next() * Math.floor(left / (count + secondCount)));
          segments.push(value, count, second, secondCount, next() < 0.3 ? 1 : times);
          for (let t = segments[segments.length - 1]; t > 0; t--) {
            for (let k = 0; k < count; k++) pixels.push(value);
            for (let k = 0; k < secondCount; k++) pixels.push(second);
          }
        }
        width = target;
        const repeat = 1 + Math.floor(next() * (next() < 0.2 ? 500 : 4));
        rows.push({ segments, repeat });
        pixelRows.push({ row: Uint8Array.from(pixels), repeat });
      }
      const height = rows.reduce((n, r) => n + r.repeat, 0);
      const fromSegments = encodePng(width, height, PALETTE, rows);
      expect(same(decode(fromSegments).pixels, expand(width, pixelRows)), `round ${round}`).toBe(true);
      // A row given as pixels is the same picture.
      expect(same(decode(encodePng(width, height, PALETTE, pixelRows)).pixels, expand(width, pixelRows)), `round ${round}`).toBe(true);
    }
  });

  it('writes a long repeat from bytes worked out once, whatever came before it and however far back it points', () => {
    // Widths on both sides of every change in how many bits a distance takes, so the repeated bytes line up every way there is.
    const widths = [1, 2, 3, 4, 5, 6, 8, 9, 12, 13, 16, 17, 24, 25, 32, 33, 48, 49, 64, 65, 96, 97, 128, 129, 192, 193, 256, 257, 384, 385, 512, 513, 768, 769, 1024, 1025, 1536, 1537, 2048, 2049, 3072, 3073, 4096, 4097, 6144, 6145, 8192, 8193, 12288, 12289, 16384, 16385, 24576, 24577, 32767];
    for (const width of widths) {
      const distance = width + 1;
      // Enough rows for at least 40 full-length pointers, and an awkward number left over.
      const repeat = Math.ceil((41 * 258 + 7) / distance) + 1;
      for (let before = 0; before < 9; before++) {
        const rows: RowRun[] = [];
        // A few literal rows first, so the repeat starts part-way through a byte.
        if (before > 0) rows.push({ row: Uint8Array.from({ length: width }, (_, x) => (x * before + before) % 4), repeat: 1 });
        rows.push({ row: Uint8Array.from({ length: width }, (_, x) => (x % 5 < 3 ? 1 : 2)), repeat });
        rows.push({ row: new Uint8Array(width), repeat: repeat + before });
        rows.push({ row: Uint8Array.from({ length: width }, (_, x) => (x % 2 ? 3 : 1)), repeat: 2 });
        const height = rows.reduce((n, r) => n + r.repeat, 0);
        expect(same(decode(encodePng(width, height, PALETTE, rows)).pixels, expand(width, rows)), `width ${width}, ${before} before`).toBe(true);
      }
    }
  });

  it('is far smaller than the pixels it holds, at the largest size allowed', () => {
    const width = 5120;
    const rows: RowRun[] = [];
    for (let r = 0; r < 52; r++) {
      rows.push({ row: Uint8Array.from({ length: width }, (_, x) => (x % 55 < 43 ? 1 + (r % 3) : 0)), repeat: 43 });
      rows.push({ row: new Uint8Array(width), repeat: r === 51 ? 2880 - 52 * 43 - 51 * 12 : 12 });
    }
    const png = encodePng(width, 2880, PALETTE, rows);
    expect(png.length).toBeLessThan(400_000);
    expect(same(decode(png).pixels, expand(width, rows))).toBe(true);
  });

  it('refuses pictures it cannot write', () => {
    const one = [{ row: Uint8Array.of(0), repeat: 1 }];
    expect(() => encodePng(0, 1, PALETTE, one)).toThrow(RangeError);
    expect(() => encodePng(32768, 1, PALETTE, one)).toThrow(RangeError);
    expect(() => encodePng(1, 2, PALETTE, one)).toThrow(/add up/);
    expect(() => encodePng(2, 1, PALETTE, one)).toThrow(/wide/);
    expect(() => encodePng(1, 1, [], one)).toThrow(/palette/);
    expect(() => encodePng(1, 1, PALETTE, [{ row: Uint8Array.of(0), repeat: 0 }])).toThrow(/at least once/);
    expect(() => encodePng(1, 1, PALETTE, [{ row: Uint8Array.of(4), repeat: 1 }])).toThrow(/palette/);
    expect(() => encodePng(1, 1, PALETTE, [{ repeat: 1 }])).toThrow(RangeError);

    const segments = (...values: number[]) => [{ segments: values, repeat: 1 }];
    expect(SEGMENT).toBe(5);
    expect(() => encodePng(4, 1, PALETTE, segments(1, 2, 0, 0, 2))).not.toThrow();
    expect(() => encodePng(4, 1, PALETTE, segments(1, 2, 0, 0, 1))).toThrow(/wide/);
    expect(() => encodePng(4, 1, PALETTE, segments(1, 2, 0, 1, 2))).toThrow(/wide/);
    expect(() => encodePng(4, 1, PALETTE, segments(4, 2, 0, 0, 2))).toThrow(/palette/);
    expect(() => encodePng(4, 1, PALETTE, segments(1, 2, -1, 0, 2))).toThrow(/palette/);
    expect(() => encodePng(4, 1, PALETTE, segments(1.5, 2, 0, 0, 2))).toThrow(/palette/);
    expect(() => encodePng(4, 1, PALETTE, segments(1, 0, 0, 4, 1))).toThrow(/at least one pixel/);
    expect(() => encodePng(4, 1, PALETTE, segments(1, 4, 0, -1, 1))).toThrow(/at least one pixel/);
    expect(() => encodePng(4, 1, PALETTE, segments(1, 2, 0, 0, 0))).toThrow(/at least one pixel/);
    expect(() => encodePng(4, 1, PALETTE, segments(1, 2.5, 0, 0, 1))).toThrow(/at least one pixel/);
    expect(() => encodePng(4, 1, PALETTE, segments(1, 4, 0, 0))).toThrow(RangeError);
  });
});
