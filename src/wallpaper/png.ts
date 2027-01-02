/**
 * A PNG writer for pictures made of repeated rows.
 *
 * A wallpaper is a grid of flat squares: a few hundred distinct pixel rows,
 * each repeated many times. A general encoder still reads every pixel (3.6
 * million on a phone, 14 million on a 5K display), which costs more processor
 * time than a free Cloudflare Worker is allowed per request. This one is told
 * which rows repeat, writes each distinct row once, and writes every repeat
 * as a back-reference, so the work is in proportion to the distinct rows.
 *
 * The output is an ordinary 8-bit palette PNG: one deflate block with the
 * fixed Huffman codes (RFC 1951 §3.2.6) inside a zlib stream (RFC 1950).
 */

/** One row of palette indexes, and how many times in a row it appears. */
export interface RowRun {
  row: Uint8Array;
  repeat: number;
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

/** For each match length, its symbol's place in the length tables. */
const LENGTH_INDEX = new Uint8Array(MAX_MATCH + 1);
for (let index = 0; index < LENGTH_BASE.length; index++) {
  const end = index + 1 < LENGTH_BASE.length ? LENGTH_BASE[index + 1] : MAX_MATCH + 1;
  for (let length = LENGTH_BASE[index]; length < end; length++) LENGTH_INDEX[length] = index;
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
    this.bits(reverse(distanceIndex, 5), 5);
    if (DISTANCE_EXTRA[distanceIndex]) this.bits(distance - DISTANCE_BASE[distanceIndex], DISTANCE_EXTRA[distanceIndex]);
  }

  /**
   * Repeat `count` bytes from `distance` back, in as many matches as it takes.
   * A match may run past where it started: that is how a run repeats itself.
   * The caller passes a count of at least MIN_MATCH.
   */
  copy(distance: number, count: number): void {
    let distanceIndex = DISTANCE_BASE.length - 1;
    while (DISTANCE_BASE[distanceIndex] > distance) distanceIndex--;
    while (count > 0) {
      let take = Math.min(MAX_MATCH, count);
      // Never leave a tail too short to be a match.
      if (count - take > 0 && count - take < MIN_MATCH) take = count - MIN_MATCH;
      this.match(distance, distanceIndex, take);
      count -= take;
    }
  }

  finish(): Uint8Array {
    this.bits(SYMBOL_CODE[256], SYMBOL_BITS[256]); // end of block
    if (this.held > 0) this.bits(0, 8 - this.held);
    return this.bytes.subarray(0, this.size);
  }
}

/** One scanline (filter byte and pixels), run-length coded. */
function writeScanline(out: DeflateWriter, line: Uint8Array): void {
  let i = 0;
  while (i < line.length) {
    const value = line[i];
    let end = i + 1;
    while (end < line.length && line[end] === value) end++;
    out.literal(value);
    const rest = end - i - 1;
    if (rest >= MIN_MATCH) out.copy(1, rest);
    else for (let k = 0; k < rest; k++) out.literal(value);
    i = end;
  }
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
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
  const line = new Uint8Array(lineLength); // filter byte 0: the row as it is
  let a = 1;
  let b = 0;
  let written = 0;

  for (const { row, repeat } of rows) {
    if (row.length !== width) throw new RangeError('A row is not as wide as the picture.');
    if (!Number.isInteger(repeat) || repeat < 1) throw new RangeError('A row repeats at least once.');
    line.set(row, 1);
    writeScanline(out, line);
    const again = (repeat - 1) * lineLength;
    if (again >= MIN_MATCH) out.copy(lineLength, again);
    else if (again > 0) writeScanline(out, line); // a one-pixel-wide row, twice: too short to point back at
    written += repeat;

    // Adler-32 of the uncompressed data, without reading the repeats: a row
    // adds its own two sums, and the running total once per byte.
    let sum = 0;
    let weighted = 0;
    for (let i = 0; i < lineLength; i++) {
      sum += line[i];
      weighted += (lineLength - i) * line[i];
    }
    sum %= ADLER;
    weighted %= ADLER;
    for (let n = 0; n < repeat; n++) {
      b = (b + lineLength * a + weighted) % ADLER;
      a = (a + sum) % ADLER;
    }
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
