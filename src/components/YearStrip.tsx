'use client';

import React from 'react';
import { WeekData } from '@/types';
import { formatEventDates, getWeekDate } from '@/utils/dateCalculations';
import MilestoneIcon from './MilestoneIcon';

interface YearStripProps {
  /** The 52 weeks of one year of life. */
  weeks: WeekData[];
  birthDate: Date;
  selected: number;
  onSelect: (weekNumber: number) => void;
}

const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'short' });

/**
 * One row of the grid at a size a finger can hit: four lines of thirteen
 * weeks, about a season each, with every month named on its first week.
 */
export default function YearStrip({ weeks, birthDate, selected, onSelect }: YearStripProps) {
  const milestones = [...new Map(weeks.flatMap(w => [...w.events, ...(w.others ?? [])]).map(e => [e.id, e])).values()].sort(
    (a, b) => a.startDate.getTime() - b.startDate.getTime()
  );

  return (
    <div>
      <div role="group" aria-label="Weeks of this year" className="grid gap-[3px]" style={{ gridTemplateColumns: 'repeat(13, minmax(0, 1fr))' }}>
        {weeks.map((week, i) => {
          const start = getWeekDate(birthDate, week.weekNumber);
          const newMonth = i === 0 || start.getMonth() !== getWeekDate(birthDate, week.weekNumber - 1).getMonth();
          const isSelected = week.weekNumber === selected;
          const background = week.event
            ? week.event.color
            : week.isCurrent
              ? 'var(--week-current)'
              : week.isPast
                ? 'var(--week-past)'
                : 'var(--week-future)';
          const onDark = week.event || week.isCurrent;
          return (
            <button
              key={week.weekNumber}
              onClick={() => onSelect(week.weekNumber)}
              // The Previous and Next week buttons do this from the keyboard
              // without 52 more stops.
              tabIndex={-1}
              aria-label={`Week ${week.weekNumber.toLocaleString()}${[...week.events, ...(week.others ?? [])].map(e => `, ${e.title}`).join('')}`}
              aria-pressed={isSelected}
              className="relative h-7 rounded-[3px] flex items-center justify-center overflow-hidden text-[8px] font-mono"
              style={{
                backgroundColor: background,
                backgroundImage: week.others
                  ? `linear-gradient(135deg, transparent 50%, ${week.others[0].color} 50%)`
                  : undefined,
                color: onDark ? '#ffffff' : week.isPast ? 'var(--paper)' : 'var(--muted)',
                outline: isSelected ? '2px solid var(--accent)' : undefined,
                outlineOffset: 1,
              }}
            >
              {newMonth ? monthFormat.format(start) : week.event && <MilestoneIcon name={week.event.icon} className="w-3 h-3 opacity-85" />}
              {week.note && <span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-current" />}
            </button>
          );
        })}
      </div>
      {milestones.length > 0 && (
        <ul className="mt-2 max-h-16 overflow-y-auto text-xs text-[var(--muted)]">
          {milestones.map(event => (
            <li key={event.id} className="flex items-center gap-2">
              <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: event.color }} />
              <span className="truncate text-[var(--ink)]">{event.title}</span>
              <span className="whitespace-nowrap">{formatEventDates(event)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
