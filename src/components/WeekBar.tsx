'use client';

import React, { useState } from 'react';
import { LifeEvent, WeekData } from '@/types';
import { formatWeekRange, getAgeFromWeek } from '@/utils/dateCalculations';
import NoteEditor from './NoteEditor';
import YearStrip from './YearStrip';
import { WEEKS_PER_ROW } from '@/utils/gridNavigation';
import { FaCalendarAlt, FaChevronLeft, FaChevronRight, FaEdit, FaPlus, FaTimes } from 'react-icons/fa';

interface WeekBarProps {
  ref?: React.Ref<HTMLDivElement>;
  week: WeekData;
  birthDate: Date;
  total: number;
  onMove: (weekNumber: number) => void;
  onClose: () => void;
  /** Left out for a shared calendar, which is read-only. */
  onAdd?: () => void;
  onEdit?: (event: LifeEvent) => void;
  onNote?: (text: string) => void;
  /** The 52 weeks of the selected week's year. */
  year: WeekData[];
}

/**
 * The selected week, pinned to the bottom of the screen. The squares are under
 * 5px on a phone, so the arrows are there to correct a tap that landed one off.
 */
export default function WeekBar({ ref, week, birthDate, total, onMove, onClose, onAdd, onEdit, onNote, year }: WeekBarProps) {
  const [showYear, setShowYear] = useState(false);
  const { weekNumber, events } = week;
  const stepClass =
    'p-2.5 rounded-md text-[var(--muted)] hover:text-[var(--accent)] disabled:opacity-30 disabled:hover:text-[var(--muted)]';

  return (
    <div className="print-hide fixed inset-x-0 bottom-0 z-30 p-3 pointer-events-none">
      <div
        ref={ref}
        role="group"
        aria-label="Selected week"
        tabIndex={-1}
        className="pointer-events-auto mx-auto max-w-2xl bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-[var(--shadow-card-lg)] p-3 space-y-2 max-h-[70vh] overflow-y-auto outline-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-1 min-w-0">
          <button
            onClick={() => onMove(weekNumber - 1)}
            disabled={weekNumber <= 1}
            className={stepClass}
            aria-label="Previous week"
          >
            <FaChevronLeft className="w-3 h-3" />
          </button>
          <div className="text-sm text-center min-w-44" aria-live="polite">
            <div className="font-medium text-[var(--ink)]">
              Week {weekNumber.toLocaleString()} · age {getAgeFromWeek(weekNumber)}
            </div>
            <div className="text-xs text-[var(--muted)]">{formatWeekRange(birthDate, weekNumber)}</div>
          </div>
          <button
            onClick={() => onMove(weekNumber + 1)}
            disabled={weekNumber >= total}
            className={stepClass}
            aria-label="Next week"
          >
            <FaChevronRight className="w-3 h-3" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {events.map(event => {
            const label = (
              <>
                <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: event.color }} />
                <span className="truncate">{event.title}</span>
              </>
            );
            const chipClass = 'flex items-center gap-2 max-w-48 px-2.5 py-1.5 text-sm text-[var(--ink)]';
            return onEdit ? (
              <button
                key={event.id}
                onClick={() => onEdit(event)}
                aria-label={`Edit ${event.title}`}
                className={`${chipClass} rounded-md border border-[var(--line)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors`}
              >
                {label}
                <FaEdit className="w-3 h-3 flex-shrink-0 text-[var(--muted)]" />
              </button>
            ) : (
              <span key={event.id} className={chipClass}>{label}</span>
            );
          })}
          {week.others?.map(event => (
            <span key={event.id} className="flex items-center gap-2 max-w-60 px-2.5 py-1.5 text-sm text-[var(--muted)]">
              <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: event.color }} />
              <span className="truncate">{event.title}</span>
            </span>
          ))}
          {onAdd && (
            <button
              onClick={onAdd}
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium bg-[var(--ink)] text-[var(--paper)] hover:bg-[var(--accent)] transition-colors"
            >
              <FaPlus className="w-3 h-3" />
              Add milestone here
            </button>
          )}
          <button
            onClick={() => setShowYear(!showYear)}
            aria-expanded={showYear}
            className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm border border-[var(--line)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
          >
            <FaCalendarAlt className="w-3 h-3" />
            Year
          </button>
          <button onClick={onClose} className={stepClass} aria-label="Close">
            <FaTimes className="w-3 h-3" />
          </button>
        </div>
        </div>

        {showYear && (
          <div>
            <div className="flex items-center justify-center gap-1 text-xs text-[var(--muted)]">
              <button
                onClick={() => onMove(weekNumber - WEEKS_PER_ROW)}
                disabled={weekNumber <= WEEKS_PER_ROW}
                className={stepClass}
                aria-label="Previous year"
              >
                <FaChevronLeft className="w-3 h-3" />
              </button>
              Age {getAgeFromWeek(weekNumber)}
              <button
                onClick={() => onMove(weekNumber + WEEKS_PER_ROW)}
                disabled={weekNumber + WEEKS_PER_ROW > total}
                className={stepClass}
                aria-label="Next year"
              >
                <FaChevronRight className="w-3 h-3" />
              </button>
            </div>
            <YearStrip weeks={year} birthDate={birthDate} selected={weekNumber} onSelect={onMove} />
          </div>
        )}

        {onNote ? (
          <NoteEditor key={weekNumber} initial={week.note ?? ''} onSave={onNote} />
        ) : (
          week.note && <p className="whitespace-pre-line px-1 text-sm text-[var(--ink)]">{week.note}</p>
        )}
      </div>
    </div>
  );
}
