import { lastDayAt, parseStrictDate } from './dateCalculations';
import { Category, parseCategory } from './categories';
import { eventColors } from './eventColors';
import { FALLBACK_ICON, iconOptions } from './icons';
import { MAX_TITLE_LENGTH } from './limits';

export interface ParsedCsvEvent {
  title: string;
  startDate: Date;
  endDate: Date;
  ongoing?: boolean;
  color: string;
  icon: string;
  category?: Category;
}

export interface CsvImportResult {
  events: ParsedCsvEvent[];
  errors: string[];
}

/**
 * Template offered for download. Only title and start_date are required;
 * end_date defaults to start_date, colours are auto-assigned when blank,
 * and unknown icons fall back to a default.
 */
export const CSV_TEMPLATE = [
  'title,start_date,end_date,color,icon',
  'University,2010-09-01,2014-06-15,#33718f,Graduation',
  'First job,2014-07-01,2018-03-31,#c9921e,Briefcase',
  'Wedding day,2019-05-18,,#a63d2f,Marriage',
  'Trip to Japan,2022-04-02,2022-04-16,,Plane',
].join('\n');

const COLUMN_ALIASES: Record<string, string[]> = {
  title: ['title', 'event', 'name', 'milestone'],
  startDate: ['start_date', 'startdate', 'start date', 'start', 'from'],
  endDate: ['end_date', 'enddate', 'end date', 'end', 'to'],
  color: ['color', 'colour'],
  category: ['category', 'group'],
  icon: ['icon', 'event_type', 'event type', 'type'],
};

interface CsvRow {
  cells: string[];
  /** The line of the file the row starts on, as a spreadsheet numbers it. */
  line: number;
}

/**
 * Spreadsheets in much of Europe save "CSV" with semicolons, because the comma
 * is their decimal mark. Whichever the header row uses more of is the separator.
 */
function detectDelimiter(text: string): string {
  const header = text.split(/\r?\n|\r/, 1)[0];
  const count = (mark: string) => header.split(mark).length - 1;
  return [',', ';', '\t'].reduce((best, mark) => (count(mark) > count(best) ? mark : best));
}

/**
 * Minimal CSV parser: handles quoted fields, escaped quotes and CRLF. A quote
 * only opens a quoted field at the start of one: inside a field it is just a
 * character, so `Grew 6" taller` does not swallow the rest of the file.
 */
function parseCsv(text: string): CsvRow[] {
  const delimiter = detectDelimiter(text);
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let startedOn = 1;

  const endRow = () => {
    cells.push(field);
    rows.push({ cells, line: startedOn });
    cells = [];
    field = '';
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const lineBreak = ch === '\n' || ch === '\r';
    if (ch === '\r' && text[i + 1] === '\n') i++;
    if (lineBreak) line++;

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += lineBreak ? '\n' : ch;
      }
    } else if (ch === '"' && field.trim() === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(field);
      field = '';
    } else if (lineBreak) {
      endRow();
      startedOn = line;
    } else {
      field += ch;
    }
  }
  if (field !== '' || cells.length > 0) endRow();

  return rows.filter(row => row.cells.some(cell => cell.trim() !== ''));
}

function resolveIcon(value: string): string {
  const match = iconOptions.find(o => o.name.toLowerCase() === value.trim().toLowerCase());
  return match ? match.name : FALLBACK_ICON;
}

function resolveColor(value: string, rowIndex: number): string {
  const trimmed = value.trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed)) return trimmed;
  return eventColors[rowIndex % eventColors.length];
}

/** What people write in the end column for something that has not ended. */
const ONGOING = /^(ongoing|present|now|current)$/i;

/**
 * Parse an uploaded milestones CSV. Rows that can't be salvaged are
 * reported per-row and skipped; the rest import. Dates are validated
 * against the user's birth date and life expectancy, like the form.
 */
export function parseEventsCsv(text: string, birthDate: Date, endAge: number, now: Date = new Date()): CsvImportResult {
  const rows = parseCsv(text);
  const errors: string[] = [];
  const events: ParsedCsvEvent[] = [];

  if (rows.length === 0) {
    return { events, errors: ['The file is empty.'] };
  }

  const header = rows[0].cells.map(cell => cell.trim().toLowerCase());
  const columns: Record<string, number> = {};
  for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
    columns[key] = header.findIndex(cell => aliases.includes(cell));
  }

  if (columns.title === -1 || columns.startDate === -1) {
    return {
      events,
      errors: ['Could not find "title" and "start_date" columns. Download the template to see the expected format.'],
    };
  }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const maxDate = lastDayAt(birthDate, endAge);

  const cell = (row: string[], key: string): string =>
    columns[key] >= 0 ? (row[columns[key]] ?? '') : '';

  // What a spreadsheet makes of a date depends on where it was saved, and
  // 9/1/2010 is September in one country and January in another: no guessing.
  const wanted = (raw: string) => `must be YYYY-MM-DD, such as 2010-09-01${raw ? `, not "${raw.slice(0, 20)}"` : ''}`;

  for (const { cells: row, line } of rows.slice(1)) {

    const title = cell(row, 'title').trim();
    if (!title) {
      errors.push(`Row ${line}: missing title.`);
      continue;
    }

    const startRaw = cell(row, 'startDate').trim();
    const startDate = parseStrictDate(startRaw);
    if (!startDate) {
      errors.push(`Row ${line} (${title}): start date ${wanted(startRaw)}.`);
      continue;
    }

    const endRaw = cell(row, 'endDate').trim();
    const ongoing = ONGOING.test(endRaw);
    const endDate = ongoing ? today : endRaw ? parseStrictDate(endRaw) : startDate;
    if (!endDate) {
      errors.push(`Row ${line} (${title}): end date ${wanted(endRaw)}, or "ongoing", or blank.`);
      continue;
    }

    if (endDate < startDate) {
      errors.push(
        ongoing
          ? `Row ${line} (${title}): an ongoing milestone cannot start in the future.`
          : `Row ${line} (${title}): end date is before start date.`
      );
      continue;
    }
    if (startDate < birthDate) {
      errors.push(`Row ${line} (${title}): starts before your birth date.`);
      continue;
    }
    if (!ongoing && endDate > maxDate) {
      errors.push(`Row ${line} (${title}): ends after age ${endAge}.`);
      continue;
    }

    const category = parseCategory(cell(row, 'category'));
    events.push({
      title: title.slice(0, MAX_TITLE_LENGTH),
      startDate,
      endDate,
      ...(ongoing ? { ongoing } : {}),
      color: resolveColor(cell(row, 'color'), events.length),
      icon: resolveIcon(cell(row, 'icon')),
      ...(category ? { category } : {}),
    });
  }

  return { events, errors };
}
