import type { Category } from '@/utils/categories';

export interface LifeEvent {
  id: string;
  title: string;
  startDate: Date;
  /** For an ongoing milestone this is today; see resolveOngoing. */
  endDate: Date;
  /** Still going: it grows by a square each week. */
  ongoing?: boolean;
  color: string;
  icon: string;
  /** Left out until chosen; until then it follows from the icon. See utils/categories. */
  category?: Category;
  startWeekNumber: number;
  endWeekNumber: number;
}

export interface UserData {
  name: string;
  birthDate: Date;
  endAge: number;
  quote: string;
  events: LifeEvent[];
  /** Week notes by calendar day, `YYYY-MM-DD`. See utils/notes. */
  notes: Record<string, string>;
}

export interface WeekData {
  weekNumber: number;
  year: number;
  weekInYear: number;
  isPast: boolean;
  isCurrent: boolean;
  /** The event that owns the square: the shortest one covering this week. */
  event?: LifeEvent;
  /** Every event covering this week, owner first. */
  events: LifeEvent[];
  /** Someone else's events here, when two calendars are compared, owner first. */
  others?: LifeEvent[];
  /** The user's note on this week. */
  note?: string;
}

export type PrintSize = 'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'A5';

export interface PrintConfig {
  size: PrintSize;
  /** ISO 216 portrait dimensions, for the CSS page size. */
  widthMm: number;
  heightMm: number;
  width: string;
  height: string;
  boxSize: string;
  gap: string;
  fontSize: string;
  /** Root font size: scales the rem-based legend, quote and stats with the paper. */
  rootSize: string;
}

export type AppPhase = 'setup' | 'events' | 'calendar';
