/**
 * A PNG writer for pictures made of repeated rows.
 *
 * A wallpaper is a grid of flat squares: a few hundred distinct pixel rows,
 * each repeated many times. A general encoder still reads every pixel (3.6
 * million on a phone, 14 million on a 5K display), which costs more processor
 * time than a free Cloudflare Worker is allowed per request. This one never
 * sees a pixel. It is given each distinct row once, and how many times the
 * row repeats. A row is given as segments: a square and the gap after it,
 * and how many times that pair repeats. The pair is written once with a
 * pointer back to it for the rest, and the repeats of a row are pointers
 * back to the row.
 *
 * Deflate can point back at no more than 258 bytes at a time, so a larger
 * picture still means more pointers. They are all alike, though, so their
 * bytes are worked out once and then copied: what grows with the picture is
 * a memory copy and a checksum, over about a byte for every 86 pixels.
 *
 * The output is an ordinary 8-bit palette PNG: one deflate block with the
 * fixed Huffman codes (RFC 1951 §3.2.6) inside a zlib stream (RFC 1950).
 */

/**
 * One row, and how many times in a row it appears. The row is either its
 * pixels, as palette indexes, or its segments.
 *
 * A segment is five numbers: a palette index and how many pixels of it, a
 * second index and count, and how many times that pair repeats. The second
 * count may be zero, for a plain run.
 */
export interface RowRun {
  row?: Uint8Array;
  segments?: ArrayLike<number>;
  repeat: number;
}

/** Numbers per segment. */
export const SEGMENT = 5;

/** A row of pixels as segments, one for each run of one value. */
export function segmentsOf(row: Uint8Array): number[] {
  const segments: number[] = [];
  let i = 0;
  while (i < row.length) {
    const value = row[i];
    let end = i + 1;
    while (end < row.length && row[end] === value) end++;
    segments.push(value, end - i, 0, 0, 1);
    i = end;
  }
  return segments;
}

export type Rgb = readonly [number, number, number];

const MAX_MATCH = 258;
const MIN_MATCH = 3;
/** Deflate cannot point further back than this. */
const MAX_DISTANCE = 32768;
const ADLER = 65521;

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

/** Huffman codes are written most significant bit first; everything else least. */
function reverse(code: number, bits: number): number {
  let out = 0;
  for (let i = 0; i < bits; i++) out |= ((code >> i) & 1) << (bits - 1 - i);
  return out;
}

/** The fixed code for each literal or length symbol, already reversed, and its width. */
const SYMBOL_CODE = new Uint16Array(288);
const SYMBOL_BITS = new Uint8Array(288);
for (let symbol = 0; symbol < 288; symbol++) {
  const [code, bits] =
    symbol < 144 ? [0x30 + symbol, 8] : symbol < 256 ? [0x190 + symbol - 144, 9] : symbol < 280 ? [symbol - 256, 7] : [0xc0 + symbol - 280, 8];
  SYMBOL_CODE[symbol] = reverse(code, bits);
  SYMBOL_BITS[symbol] = bits;
}

/** The five-bit code for each distance symbol, already reversed. */
const DISTANCE_CODE = new Uint8Array(DISTANCE_BASE.length);
for (let index = 0; index < DISTANCE_BASE.length; index++) DISTANCE_CODE[index] = reverse(index, 5);

/** For each match length, its symbol's place in the length tables. */
const LENGTH_INDEX = new Uint8Array(MAX_MATCH + 1);
for (let index = 0; index < LENGTH_BASE.length; index++) {
  const end = index + 1 < LENGTH_BASE.length ? LENGTH_BASE[index + 1] : MAX_MATCH + 1;
  for (let length = LENGTH_BASE[index]; length < end; length++) LENGTH_INDEX[length] = index;
}

/**
 * A full-length match at one distance is the same bits every time: the
 * length symbol (8 bits, nothing extra), then the distance. After a few of
 * them the bits are back on a byte boundary, and the bytes come round again.
 */
interface Cycle {
  /** How many matches until the bytes repeat. */
  matches: number;
  /** How many bytes that is. */
  unit: number;
  /** Those bytes, for each number of bits (0 to 7) that may be waiting when the cycle starts. */
  phases: Uint8Array[];
}

function cycleOf(distance: number, distanceIndex: number): Cycle {
  const head = SYMBOL_CODE[285] | (DISTANCE_CODE[distanceIndex] << 8);
  const extraBits = DISTANCE_EXTRA[distanceIndex];
  const extra = distance - DISTANCE_BASE[distanceIndex];
  const width = 13 + extraBits;
  const matches = width % 8 === 0 ? 1 : width % 4 === 0 ? 2 : width % 2 === 0 ? 4 : 8;
  const unit = (matches * width) / 8;

  // One cycle, starting on a byte boundary.
  const stream = new Uint8Array(unit);
  let hold = 0;
  let held = 0;
  let size = 0;
  for (let i = 0; i < matches; i++) {
    for (const [value, count] of [[head, 13], [extra, extraBits]]) {
      hold |= value << held;
      held += count;
      while (held >= 8) {
        stream[size++] = hold & 0xff;
        hold >>>= 8;
        held -= 8;
      }
    }
  }

  // The same bits starting 1 to 7 bits into a byte. The low bits of each byte
  // are the high bits of the one before, and of the last for the first.
  const phases: Uint8Array[] = [];
  for (let shift = 0; shift < 8; shift++) {
    const bytes = new Uint8Array(unit);
    for (let j = 0; j < unit; j++) {
      const before = stream[(j + unit - 1) % unit];
      bytes[j] = ((stream[j] << shift) | (before >>> (8 - shift))) & 0xff;
    }
    phases.push(bytes);
  }
  return { matches, unit, phases };
}

class DeflateWriter {
  private bytes = new Uint8Array(1 << 14);
  private size = 0;
  private hold = 0;
  private held = 0;

  /** `count` is at most 16, so with under 8 bits already held this stays inside 32 bits. */
  private bits(value: number, count: number): void {
    this.hold |= value << this.held;
    this.held += count;
    while (this.held >= 8) {
      if (this.size === this.bytes.length) {
        const grown = new Uint8Array(this.bytes.length * 2);
        grown.set(this.bytes);
        this.bytes = grown;
      }
      this.bytes[this.size++] = this.hold & 0xff;
      this.hold >>>= 8;
      this.held -= 8;
    }
  }

  start(): void {
    this.bits(1, 1); // the only block
    this.bits(1, 2); // fixed Huffman codes
  }

  literal(byte: number): void {
    this.bits(SYMBOL_CODE[byte], SYMBOL_BITS[byte]);
  }

  /** Repeat `length` bytes (3 to 258) from `distance` bytes back. */
  private match(distance: number, distanceIndex: number, length: number): void {
    const index = LENGTH_INDEX[length];
    this.bits(SYMBOL_CODE[257 + index], SYMBOL_BITS[257 + index]);
    if (LENGTH_EXTRA[index]) this.bits(length - LENGTH_BASE[index], LENGTH_EXTRA[index]);
    this.bits(DISTANCE_CODE[distanceIndex], 5);
    if (DISTANCE_EXTRA[distanceIndex]) this.bits(distance - DISTANCE_BASE[distanceIndex], DISTANCE_EXTRA[distanceIndex]);
  }

  private lastDistance = 0;
  private lastIndex = 0;
  private cycles = new Map<number, Cycle>();

  /**
   * Repeat `count` bytes from `distance` back, in as many matches as it takes.
   * A match may run past where it started: that is how a run repeats itself.
   * The caller passes a count of at least MIN_MATCH.
   */
  copy(distance: number, count: number): void {
    if (distance !== this.lastDistance) {
      let index = DISTANCE_BASE.length - 1;
      while (DISTANCE_BASE[index] > distance) index--;
      this.lastDistance = distance;
      this.lastIndex = index;
    }
    const distanceIndex = this.lastIndex;

    let full = Math.floor(count / MAX_MATCH);
    let tail = count - full * MAX_MATCH;
    // Never leave a tail too short to be a match: take it from the last full one.
    if (tail > 0 && tail < MIN_MATCH) {
      full -= 1;
      tail += MAX_MATCH;
    }

    if (full > 0) {
      let cycle = this.cycles.get(distance);
      if (!cycle && full >= 16) {
        cycle = cycleOf(distance, distanceIndex);
        this.cycles.set(distance, cycle);
      }
      if (cycle && full >= cycle.matches) {
        // Whole cycles of full-length matches, from bytes worked out once.
        const times = Math.floor(full / cycle.matches);
        const unit = cycle.unit;
        const pattern = cycle.phases[this.held];
        const waiting = (1 << this.held) - 1;
        const start = this.size;
        const end = start + times * unit;
        this.reserve(end);
        // The first byte still owes the bits that were waiting to be written.
        this.bytes.set(pattern, start);
        this.bytes[start] = (pattern[0] & ~waiting) | (this.hold & waiting);
        if (times > 1) {
          const from = start + unit;
          this.bytes.set(pattern, from);
          for (let have = from + unit; have < end; ) {
            const step = Math.min(have - from, end - have);
            this.bytes.copyWithin(have, from, from + step);
            have += step;
          }
        }
        this.size = end;
        // A cycle ends where it began, so the bits left waiting are its own last ones.
        this.hold = pattern[0] & waiting;
        full -= times * cycle.matches;
      }
      if (full > 0) {
        const head = SYMBOL_CODE[285] | (DISTANCE_CODE[distanceIndex] << 8);
        const extraBits = DISTANCE_EXTRA[distanceIndex];
        const extra = distance - DISTANCE_BASE[distanceIndex];
        for (let i = 0; i < full; i++) {
          this.bits(head, 13);
          if (extraBits) this.bits(extra, extraBits);
        }
      }
    }

    while (tail > 0) {
      let take = Math.min(MAX_MATCH, tail);
      if (tail - take > 0 && tail - take < MIN_MATCH) take = tail - MIN_MATCH;
      this.match(distance, distanceIndex, take);
      tail -= take;
    }
  }

  /** Room for the output to reach `size` bytes. */
  private reserve(size: number): void {
    if (size <= this.bytes.length) return;
    let room = this.bytes.length;
    while (room < size) room *= 2;
    const grown = new Uint8Array(room);
    grown.set(this.bytes.subarray(0, this.size));
    this.bytes = grown;
  }

  finish(): Uint8Array {
    this.bits(SYMBOL_CODE[256], SYMBOL_BITS[256]); // end of block
    if (this.held > 0) this.bits(0, 8 - this.held);
    return this.bytes.subarray(0, this.size);
  }
}

/** `count` bytes of one value: the byte, then a pointer to itself. */
function writeRun(out: DeflateWriter, value: number, count: number): void {
  out.literal(value);
  if (count - 1 >= MIN_MATCH) out.copy(1, count - 1);
  else for (let k = 1; k < count; k++) out.literal(value);
}

/** One scanline: the filter byte, then each segment's pair once and a pointer back for its repeats. */
function writeScanline(out: DeflateWriter, segments: ArrayLike<number>): void {
  out.literal(0); // filter 0: the row as it is
  for (let i = 0; i < segments.length; i += SEGMENT) {
    const value = segments[i];
    const count = segments[i + 1];
    const second = segments[i + 2];
    const secondCount = segments[i + 3];
    const times = segments[i + 4];
    writeRun(out, value, count);
    if (secondCount > 0) writeRun(out, second, secondCount);
    const rest = (times - 1) * (count + secondCount);
    if (rest >= MIN_MATCH) out.copy(count + secondCount, rest);
    else {
      // One or two bytes: too short to point back at.
      for (let k = 1; k < times; k++) {
        writeRun(out, value, count);
        if (secondCount > 0) writeRun(out, second, secondCount);
      }
    }
  }
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

/** Three more tables, so the checksum can take four bytes at a step. */
const CRC_TABLE_1 = new Uint32Array(256);
const CRC_TABLE_2 = new Uint32Array(256);
const CRC_TABLE_3 = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  CRC_TABLE_1[n] = CRC_TABLE[CRC_TABLE[n] & 0xff] ^ (CRC_TABLE[n] >>> 8);
  CRC_TABLE_2[n] = CRC_TABLE[CRC_TABLE_1[n] & 0xff] ^ (CRC_TABLE_1[n] >>> 8);
  CRC_TABLE_3[n] = CRC_TABLE[CRC_TABLE_2[n] & 0xff] ^ (CRC_TABLE_2[n] >>> 8);
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  let i = 0;
  for (const end = bytes.length - 3; i < end; i += 4) {
    crc ^= bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
    crc = CRC_TABLE_3[crc & 0xff] ^ CRC_TABLE_2[(crc >>> 8) & 0xff] ^ CRC_TABLE_1[(crc >>> 16) & 0xff] ^ CRC_TABLE[crc >>> 24];
  }
  for (; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/**
 * Encode a picture given as runs of rows, top to bottom. Every row is `width`
 * palette indexes, and the repeats must add up to `height`.
 */
export function encodePng(width: number, height: number, palette: readonly Rgb[], rows: Iterable<RowRun>): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new RangeError('Bad picture size.');
  if (width + 1 > MAX_DISTANCE) throw new RangeError('Picture too wide.');
  if (palette.length < 1 || palette.length > 256) throw new RangeError('A palette holds 1 to 256 colours.');

  const out = new DeflateWriter();
  out.start();
  const lineLength = width + 1;
  let a = 1;
  let b = 0;
  let written = 0;

  for (const { row, segments = row && segmentsOf(row), repeat } of rows) {
    if (!segments) throw new RangeError('A row needs its pixels or its segments.');
    if (!Number.isInteger(repeat) || repeat < 1) throw new RangeError('A row repeats at least once.');

    // Adler-32 of the uncompressed data, without reading it. The first sum
    // adds every byte. The second adds the first sum after every byte, so a
    // byte counts once for each byte from itself to the end of the line.
    // `at` is how far into the line a segment starts; the filter byte, a
    // zero, is the first.
    let sum = 0;
    let weighted = 0;
    let at = 1;
    for (let i = 0; i < segments.length; i += SEGMENT) {
      const value = segments[i];
      const count = segments[i + 1];
      const second = segments[i + 2];
      const secondCount = segments[i + 3];
      const times = segments[i + 4];
      // `x | 0` is x only for a whole number that fits in 32 bits.
      if ((value | 0) !== value || (second | 0) !== second || value < 0 || value >= palette.length || second < 0 || second >= palette.length) {
        throw new RangeError('A pixel is not in the palette.');
      }
      if ((count | 0) !== count || count < 1 || (secondCount | 0) !== secondCount || secondCount < 0 || (times | 0) !== times || times < 1) {
        throw new RangeError('A segment is at least one pixel, at least once.');
      }
      const pair = count + secondCount;
      // What one pair adds to each sum, were it at the start of the segment.
      const pairSum = value * count + second * secondCount;
      const toEnd = lineLength - at;
      const pairWeighted =
        value * (count * toEnd - (count * (count - 1)) / 2) + second * (secondCount * (toEnd - count) - (secondCount * (secondCount - 1)) / 2);
      // Each later pair is `pair` bytes nearer the end of the line.
      sum += times * pairSum;
      weighted += times * pairWeighted - pairSum * pair * ((times * (times - 1)) / 2);
      at += times * pair;
    }
    if (at !== lineLength) throw new RangeError('A row is not as wide as the picture.');

    if (sum === 0) {
      // Bare paper, filter byte and all: one run of zeros however many rows
      // it is, which takes fewer bits than pointing back a whole row.
      out.literal(0);
      const rest = repeat * lineLength - 1;
      if (rest >= MIN_MATCH) out.copy(1, rest);
      else for (let k = 0; k < rest; k++) out.literal(0);
    } else {
      writeScanline(out, segments);
      const again = (repeat - 1) * lineLength;
      if (again >= MIN_MATCH) out.copy(lineLength, again);
      else if (again > 0) writeScanline(out, segments); // a one-pixel-wide row, twice: too short to point back at
    }
    written += repeat;
    sum %= ADLER;
    weighted %= ADLER;

    // The row `repeat` times over. Each time, the second sum takes the first
    // once per byte and then the row's own; the first takes the row's. Kept
    // under 2^53 by reducing before each multiplication.
    const triangle = ((repeat * (repeat - 1)) / 2) % ADLER;
    b = (b + repeat * weighted + lineLength * ((repeat * a) % ADLER) + lineLength * ((sum * triangle) % ADLER)) % ADLER;
    a = (a + repeat * sum) % ADLER;
  }
  if (written !== height) throw new RangeError('The rows do not add up to the height.');

  const deflated = out.finish();
  const zlib = new Uint8Array(2 + deflated.length + 4);
  zlib[0] = 0x78; // deflate, 32K window
  zlib[1] = 0x01; // no preset dictionary; makes the two bytes a multiple of 31
  zlib.set(deflated, 2);
  new DataView(zlib.buffer).setUint32(2 + deflated.length, ((b << 16) | a) >>> 0);

  const header = new Uint8Array(13);
  const headerView = new DataView(header.buffer);
  headerView.setUint32(0, width);
  headerView.setUint32(4, height);
  header[8] = 8; // bits per pixel
  header[9] = 3; // palette colour

  const colours = new Uint8Array(palette.length * 3);
  palette.forEach(([r, g, bl], i) => colours.set([r, g, bl], i * 3));

  const parts = [
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk('IHDR', header),
    chunk('PLTE', colours),
    chunk('IDAT', zlib),
    chunk('IEND', new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}
