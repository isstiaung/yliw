'use client';

import React, { useLayoutEffect, useRef } from 'react';
import { WeekData } from '@/types';
import { formatWeekRange, getAgeFromWeek } from '@/utils/dateCalculations';

export interface TooltipTarget {
  week: WeekData;
  /** Centre and top of the square, relative to the tooltip's positioned parent. */
  x: number;
  y: number;
  /** Side of the square. */
  size: number;
}

const OFFSET = 8;

/**
 * The single hover card for the whole grid.
 *
 * One instance is rendered and moved, rather than one per square: at 4,680
 * squares the per-box version was about 80% of the page's DOM nodes to display
 * one card at a time.
 *
 * It sits outside the grid's scrolling box, which would clip it on the top
 * rows, and is placed once its size is known: kept within the card sideways,
 * and below the square when there is no room above it on screen.
 */
export default function WeekTooltip({ target, birthDate }: { target: TooltipTarget | null; birthDate: Date }) {
  const ref = useRef<HTMLDivElement>(null);
  const arrowRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const card = ref.current;
    const arrow = arrowRef.current;
    const parent = card?.offsetParent;
    if (!target || !card || !arrow || !parent) return;

    const { x, y, size } = target;
    const width = card.offsetWidth;
    const left = Math.max(0, Math.min(x - width / 2, parent.clientWidth - width));
    const above = y - OFFSET - card.offsetHeight;
    const below = parent.getBoundingClientRect().top + above < 0;

    card.style.left = `${left}px`;
    card.style.top = `${below ? y + size + OFFSET : above}px`;
    arrow.style.left = `${x - left}px`;
    arrow.style.top = below ? '0' : '100%';
  }, [target]);

  if (!target) return null;

  const { week } = target;
  const age = getAgeFromWeek(week.weekNumber);

  return (
    <div
      ref={ref}
      role="tooltip"
      className="pointer-events-none absolute z-20 px-2.5 py-1.5 bg-[var(--ink)] text-[var(--paper)] text-xs rounded-md shadow-lg whitespace-nowrap print-hide"
    >
      <div className="text-center">
        <div className="font-medium">Week {week.weekNumber}</div>
        <div className="text-[var(--paper)]/60">{formatWeekRange(birthDate, week.weekNumber)}</div>
        <div className="text-[var(--paper)]/60">Age {age}</div>
        {[...week.events, ...(week.others ?? [])].map(event => (
          <div key={event.id} className="font-medium mt-1" style={{ color: 'var(--tooltip-event)' }}>
            {event.title}
          </div>
        ))}
        {week.note && (
          <div className="mt-1 max-w-48 whitespace-pre-line text-left line-clamp-3">{week.note}</div>
        )}
      </div>
      <div
        ref={arrowRef}
        className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-[var(--ink)]"
      />
    </div>
  );
}
