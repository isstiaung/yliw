'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLifeData } from '@/contexts/LifeDataContext';
import { formatEventDates, generateWeekData, getAgeFromWeek, getWeekDate, isLabelledAge, overlayEvents, resolveOngoing, summarizeWeeks, weeksTogether } from '@/utils/dateCalculations';
import WeekBox from './WeekBox';
import WeekBar from './WeekBar';
import MilestoneDialog from './MilestoneDialog';
import WeekTooltip, { TooltipTarget } from './WeekTooltip';
import { nextWeekForKey, weekAtPoint, WEEKS_PER_ROW } from '@/utils/gridNavigation';
import PrintControls from './PrintControls';
import MilestoneViewControls from './MilestoneViewControls';
import ExportControls from './ExportControls';
import DataControls from './DataControls';
import CompareControls, { CompareBy } from './CompareControls';
import ShareControls from './ShareControls';
import ThemeControls from './ThemeControls';
import Logo from './Logo';
import { FaArrowLeft, FaEdit, FaMobileAlt, FaRedo } from 'react-icons/fa';
import Link from 'next/link';
import { applyView, legendFor, MilestoneView } from '@/utils/categories';
import { notesByWeek } from '@/utils/notes';
import { useToday } from '@/utils/useToday';
import { flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { LifeEvent, UserData } from '@/types';

interface LifeGridProps {
  /**
   * Render someone else's calendar read-only, from a share link, instead of
   * the one in local storage. Editing, sharing and data controls are hidden,
   * and nothing is written to storage.
   */
  sharedData?: UserData;
  /** Shown in place of the navigation when viewing a shared calendar. */
  banner?: React.ReactNode;
}

export default function LifeGrid({ sharedData, banner }: LifeGridProps = {}) {
  const { state, clearData, setNote, comparison, setComparison } = useLifeData();
  const router = useRouter();
  const readOnly = sharedData !== undefined;
  const today = useToday();
  const userData = useMemo(
    () =>
      sharedData
        ? { ...sharedData, events: resolveOngoing(sharedData.birthDate, sharedData.events, today) }
        : state.userData,
    [sharedData, state.userData, today]
  );

  // What is drawn: the milestones as filtered and coloured by the view.
  // Editing, sharing and the calendar file go on using userData.
  const [view, setView] = useState<MilestoneView>({ hidden: new Set(), byCategory: false });
  const shown = useMemo(() => applyView(userData?.events ?? [], view), [userData, view]);

  // Up to ~4,700 cells — only regenerate when the underlying data changes
  const ownWeeks = useMemo(
    () =>
      userData
        ? generateWeekData(
            userData.birthDate,
            userData.endAge,
            shown,
            today,
            notesByWeek(userData.birthDate, userData.notes)
          )
        : [],
    [userData, shown, today]
  );

  // Their titles carry their name from here on, so that every place that lists
  // a week's milestones says whose they are.
  const [compareBy, setCompareBy] = useState<CompareBy>('date');
  const other = readOnly ? null : comparison;
  const otherShown = useMemo(() => {
    if (!other) return [];
    const [firstName] = other.name.trim().split(/\s+/);
    return applyView(resolveOngoing(other.birthDate, other.events, today), view).map(event => ({
      ...event,
      id: `other-${event.id}`,
      title: `${firstName}: ${event.title}`,
    }));
  }, [other, view, today]);

  const weekData = useMemo(
    () =>
      other && userData
        ? overlayEvents(ownWeeks, compareBy === 'date' ? userData.birthDate : other.birthDate, otherShown)
        : ownWeeks,
    [ownWeeks, other, otherShown, compareBy, userData]
  );

  const weekLookup = useMemo(
    () => new Map(weekData.map(week => [week.weekNumber, week])),
    [weekData]
  );

  const weekRows = useMemo(() => {
    const rows = [];
    for (let i = 0; i < weekData.length; i += WEEKS_PER_ROW) {
      rows.push(weekData.slice(i, i + WEEKS_PER_ROW));
    }
    return rows;
  }, [weekData]);

  const gridRef = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<TooltipTarget | null>(null);

  // One delegated listener for the whole grid rather than handlers on 4,680
  // boxes: the squares carry their week number in `data-week`, and the shared
  // tooltip is positioned from the hovered square's box.
  const handlePointerOver = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const square = (e.target as HTMLElement).closest<HTMLElement>('[data-week]');
    const container = gridRef.current;
    if (!square || !container) {
      setTooltip(null);
      return;
    }
    const weekNumber = Number(square.dataset.week);
    const week = weekLookup.get(weekNumber);
    if (!week) return;

    const box = square.getBoundingClientRect();
    const origin = container.getBoundingClientRect();
    setTooltip({
      week,
      x: box.left - origin.left + box.width / 2,
      y: box.top - origin.top,
      size: box.width,
    });
  }, [weekLookup]);

  const clearTooltip = useCallback(() => setTooltip(null), []);

  /* ---- keyboard navigation ---------------------------------------------
     The grid is one tab stop. Focus stays on the container and
     aria-activedescendant points at the active cell, so there is no
     per-cell tabindex to shuffle and no focus() call on 4,680 elements. */

  const [activeWeek, setActiveWeek] = useState<number | null>(null);
  const [activeRect, setActiveRect] = useState<{ x: number; y: number; size: number } | null>(null);

  /** The week in the bar at the bottom. Unlike activeWeek it outlives focus, or using the bar would close it. */
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);
  const [dialog, setDialog] = useState<{ event?: LifeEvent; day?: Date } | null>(null);
  const weekGridRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  /** Entry point: the current week if it is on the calendar, else week 1. */
  const defaultWeek = useMemo(
    () => weekData.find(week => week.isCurrent)?.weekNumber ?? 1,
    [weekData]
  );

  // Focus also arrives by pointer, just before the click. The click says which
  // week was meant, so only keyboard focus starts at the current one.
  const pressing = useRef(false);

  const handleGridFocus = useCallback(() => {
    if (pressing.current) return;
    setActiveWeek(week => week ?? defaultWeek);
  }, [defaultWeek]);

  const handleGridBlur = useCallback(() => {
    setActiveWeek(null);
    setTooltip(null);
  }, []);

  const handleGridClick = (e: React.MouseEvent<HTMLDivElement>) => {
    pressing.current = false;
    const [first, second] = e.currentTarget.querySelectorAll<HTMLElement>('[data-week]');
    if (!first || !second) return;
    const box = first.getBoundingClientRect();
    const week = weekAtPoint(
      { x: e.clientX - box.left, y: e.clientY - box.top },
      { size: box.width, step: second.getBoundingClientRect().left - box.left, total: weekData.length }
    );
    setActiveWeek(week);
    setSelectedWeek(week);
  };

  const closeBar = () => {
    setSelectedWeek(null);
    weekGridRef.current?.focus({ preventScroll: true });
  };

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const current = activeWeek ?? defaultWeek;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        flushSync(() => setSelectedWeek(current)); // the bar has to exist to take focus
        barRef.current?.focus();
        return;
      }
      if (e.key === 'Escape') {
        setSelectedWeek(null);
        return;
      }
      const next = nextWeekForKey({
        key: e.key,
        current,
        total: weekData.length,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
      });
      if (next === null) return;
      // Otherwise the arrows scroll the page out from under the grid.
      e.preventDefault();
      setActiveWeek(next);
      setSelectedWeek(selected => (selected === null ? null : next));
    },
    [activeWeek, defaultWeek, weekData.length]
  );

  // The ring is placed in pixels, so it has to be placed again when the
  // squares change size.
  const [viewport, setViewport] = useState(0);
  useEffect(() => {
    const onResize = () => setViewport(n => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Position the ring and tooltip from the active cell.
  const ringWeek = activeWeek ?? selectedWeek;
  useEffect(() => {
    const container = gridRef.current;
    if (!ringWeek || !container) {
      setActiveRect(null);
      return;
    }
    const cell = container.querySelector<HTMLElement>(`[data-week="${ringWeek}"]`);
    const week = weekLookup.get(ringWeek);
    if (!cell || !week) return;

    const box = cell.getBoundingClientRect();
    const origin = container.getBoundingClientRect();
    setActiveRect({ x: box.left - origin.left, y: box.top - origin.top, size: box.width });
    if (activeWeek) {
      setTooltip({ week, x: box.left - origin.left + box.width / 2, y: box.top - origin.top, size: box.width });
    }
  }, [activeWeek, ringWeek, weekLookup, viewport]);

  // Only when the week changes: scrolling on blur too would move the page under
  // a click on its way to something else.
  useEffect(() => {
    if (!ringWeek) return;
    gridRef.current
      ?.querySelector(`[data-week="${ringWeek}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [ringWeek]);

  if (!userData) {
    return null;
  }

  const goBackToEvents = () => router.push('/');

  const selected = selectedWeek === null ? undefined : weekLookup.get(selectedWeek);

  const startOver = () => {
    if (window.confirm('Start over? This permanently clears all your data.')) {
      clearData();
      router.push('/');
    }
  };

  // One label slot per row; row n is age n
  const ages = Array.from({ length: userData.endAge }, (_, age) => age);

  const { lived: weeksLived, remaining: weeksRemaining, percentLived: pctLived } = summarizeWeeks(weekData);

  // By category, both people's milestones share the same colours.
  const legend = legendFor([...shown, ...otherShown], view.byCategory);

  const stats = [
    { label: 'Weeks lived', value: weeksLived.toLocaleString() },
    { label: 'Weeks remaining', value: weeksRemaining.toLocaleString() },
    { label: 'Life lived', value: `${pctLived}%` },
    { label: 'Milestones', value: shown.length.toLocaleString() },
  ];

  return (
    <div className="min-h-screen bg-[var(--paper)] paper-grain">
      {/* Header */}
      <div className="bg-[var(--surface)]/80 backdrop-blur border-b border-[var(--line)] print-hide">
        <div className="max-w-7xl mx-auto px-4 py-3.5">
          <div className="flex items-center justify-between">
            {readOnly ? (
              <div className="flex items-center gap-4 min-w-0">
                <Logo className="h-5 w-5 flex-shrink-0" />
                <div className="h-5 w-px bg-[var(--line)]" />
                {banner}
              </div>
            ) : (
            <div className="flex items-center gap-4">
              <Logo className="h-5 w-5" />
              <div className="h-5 w-px bg-[var(--line)]" />
              <button
                onClick={goBackToEvents}
                className="flex items-center gap-2 text-sm text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
              >
                <FaArrowLeft className="w-3.5 h-3.5" />
                Milestones
              </button>
              <div className="h-5 w-px bg-[var(--line)]" />
              <button
                onClick={startOver}
                className="flex items-center gap-2 text-sm text-[var(--muted)] hover:text-[var(--accent)] transition-colors"
              >
                <FaRedo className="w-3 h-3" />
                Start over
              </button>
            </div>
            )}
            <div className="hidden sm:block flex-shrink-0 text-xs font-mono text-[var(--muted)]">
              {userData.events.length} milestone{userData.events.length === 1 ? '' : 's'} · {weekData.length.toLocaleString()} weeks
            </div>
          </div>
        </div>
      </div>

      <div className="calendar-page max-w-7xl mx-auto p-4 sm:p-6">
        <div className="calendar-columns grid lg:grid-cols-4 gap-6">
          {/* Main Calendar */}
          <div className="lg:col-span-3 min-w-0">
            <div className="life-calendar-container card rise-in bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-[var(--shadow-card)] p-4 sm:p-6 md:p-10">
              {/* Title */}
              <div className="calendar-head text-center mb-8">
                <p className="text-xs font-mono uppercase tracking-[0.22em] text-[var(--accent)] mb-3">
                  Memento mori
                </p>
                <h1 className="title font-display text-3xl sm:text-4xl text-[var(--ink)] mb-2">
                  {userData.name}&apos;s Life in Weeks
                </h1>
                <p className="subtitle text-sm text-[var(--muted)]">
                  Born {userData.birthDate.toLocaleDateString()} · each square is one week
                </p>
              </div>

              {/* Legend */}
              <div className="legend flex flex-wrap justify-center gap-x-6 gap-y-2 mb-8 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-[2px]" style={{ background: 'var(--week-future)', border: '1px solid var(--week-future-border)' }} />
                  <span className="text-[var(--muted)]">Future</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-[2px]" style={{ background: 'var(--week-past)' }} />
                  <span className="text-[var(--muted)]">Lived</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-[2px]" style={{ background: 'var(--week-current)' }} />
                  <span className="text-[var(--muted)]">This week</span>
                </div>
                {legend.map(({ key, color, label }) => (
                  <div key={key} className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-[2px]" style={{ background: color }} />
                    <span className="text-[var(--muted)]">{label}</span>
                  </div>
                ))}
              </div>

              {/* Life Grid — --week-size / --week-gap drive both the boxes
                  and the grid tracks, so the print stylesheet can rescale
                  the whole layout by overriding just these two variables. */}
              <div
                ref={gridRef}
                className="relative"
                onPointerOver={handlePointerOver}
                onPointerLeave={clearTooltip}
              >
                <WeekTooltip target={tooltip} birthDate={userData.birthDate} />

                {/* Focus ring as an overlay rather than a class on the active
                    cell: arrow keys then change no props on any of the 4,680
                    squares, so none of them re-render. */}
                {activeRect && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute z-10 rounded-[3px] print-hide"
                    style={{
                      left: activeRect.x - 2,
                      top: activeRect.y - 2,
                      width: activeRect.size + 4,
                      height: activeRect.size + 4,
                      outline: '2px solid var(--accent)',
                      boxShadow: '0 0 0 1px var(--paper)',
                    }}
                  />
                )}

                {/* Summary first: faster to grasp than arrowing through
                    4,680 cells, and complements rather than replaces them. */}
                <p className="sr-only">
                  Life calendar for {userData.name}, born{' '}
                  {userData.birthDate.toLocaleDateString()}. {weekData.length.toLocaleString()}{' '}
                  weeks in total, one square per week from birth to age {userData.endAge}.{' '}
                  {weeksLived.toLocaleString()} weeks lived, {pctLived}% of the calendar.{' '}
                  {userData.events.length === 0
                    ? 'No milestones recorded.'
                    : `${userData.events.length} milestones: ${userData.events
                        .map(
                          event =>
                            `${event.title}, ${formatEventDates(event)}`
                        )
                        .join('; ')}.`}{' '}
                  The grid below is navigable with the arrow keys.
                </p>

                <div className={`life-grid overflow-x-auto ${selected ? 'has-bar' : ''}`}>
                <div className="flex min-w-fit mx-auto w-fit">
                  {/* Age labels column — same row size + gap so labels stay
                      aligned with the week rows at every paper size */}
                  <div
                    className="flex-shrink-0 pr-2 grid"
                    style={{
                      gridAutoRows: 'var(--week-size)',
                      rowGap: 'var(--week-gap)',
                    }}
                  >
                    {ages.map(age => (
                      <div
                        key={age}
                        className="font-mono text-[var(--muted)]/70 text-right flex items-center justify-end pr-1"
                        style={{ fontSize: 'calc(var(--week-size) * 0.85)' }}
                      >
                        {isLabelledAge(age) ? age : ''}
                      </div>
                    ))}
                  </div>

                  {/* Weeks grid. Rows are real elements rather than an
                      implicit 52-column flow, because role="grid" needs
                      role="row" children to be a navigable composite. Visually
                      identical: a column of rows, each a 52-column grid. */}
                  <div
                    ref={weekGridRef}
                    role="grid"
                    aria-label={`${userData.name}'s life in weeks. Use the arrow keys to move between weeks, and Enter to select one.`}
                    aria-activedescendant={activeWeek ? `week-${activeWeek}` : undefined}
                    tabIndex={0}
                    onKeyDown={handleKeyDown}
                    onPointerDown={() => { pressing.current = true; }}
                    onPointerCancel={() => { pressing.current = false; }}
                    onClick={handleGridClick}
                    onFocus={handleGridFocus}
                    onBlur={handleGridBlur}
                    className="outline-none"
                    style={{ rowGap: 'var(--week-gap)', display: 'grid' }}
                  >
                    {weekRows.map((row, rowIndex) => (
                      <div
                        key={rowIndex}
                        role="row"
                        className="grid"
                        style={{
                          gridTemplateColumns: 'repeat(52, var(--week-size))',
                          gridAutoRows: 'var(--week-size)',
                          columnGap: 'var(--week-gap)',
                        }}
                      >
                        {row.map(week => (
                          <WeekBox key={week.weekNumber} weekData={week} />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
                </div>
              </div>

              {/* Quote */}
              {userData.quote && (
                <div className="quote text-center mt-10 pt-8 border-t border-[var(--line)]">
                  <blockquote className="font-display italic text-lg text-[var(--ink)]">
                    &ldquo;{userData.quote}&rdquo;
                  </blockquote>
                </div>
              )}

              {/* Statistics */}
              <div className="life-stats mt-10 pt-8 border-t border-[var(--line)]">
                {/* Life progress — screen only, the printed poster stays clean */}
                <div className="print-hide mb-6">
                  <div
                    className="h-1.5 rounded-full overflow-hidden"
                    style={{ background: 'var(--week-future)' }}
                    role="progressbar"
                    aria-valuenow={pctLived}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Share of life lived"
                  >
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pctLived}%`, background: 'var(--week-past)' }}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                  {stats.map(stat => (
                    <div key={stat.label}>
                      <div className="font-display text-3xl text-[var(--ink)]">
                        {stat.value}
                      </div>
                      <div className="text-xs font-mono uppercase tracking-[0.14em] text-[var(--muted)] mt-1 print-show">
                        {stat.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Outside the card, whose entrance animation leaves a transform that
                would pin the bar to the card instead of the screen. Still the
                next thing after the grid, so Tab goes from one to the other. */}
            {selected && (
              // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- only listens for Escape from the buttons inside
              <div onKeyDown={e => { if (e.key === 'Escape') closeBar(); }}>
                <WeekBar
                  ref={barRef}
                  week={selected}
                  birthDate={userData.birthDate}
                  total={weekData.length}
                  onMove={setSelectedWeek}
                  onClose={closeBar}
                  onAdd={readOnly ? undefined : () => setDialog({ day: getWeekDate(userData.birthDate, selected.weekNumber) })}
                  onEdit={readOnly ? undefined : ({ id }) => setDialog({ event: userData.events.find(e => e.id === id) })}
                  year={weekRows[getAgeFromWeek(selected.weekNumber)]}
                  onNote={readOnly ? undefined : text => setNote(selected.weekNumber, text)}
                />
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="lg:col-span-1 print-hide">
            <div className="space-y-5">
              <ThemeControls />
              {userData.events.length > 0 && (
                <MilestoneViewControls events={userData.events} view={view} onChange={setView} />
              )}
              <PrintControls years={userData.endAge} />
              <ExportControls userData={{ ...userData, events: shown }} events={userData.events} legend={legend} weekData={weekData} />
              {!readOnly && (
                <div className="card bg-[var(--surface)] border border-[var(--line)] rounded-lg p-5">
                  <h3 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--muted)] mb-4">Wallpaper</h3>
                  <Link
                    href="/wallpaper"
                    className="w-full px-4 py-2.5 rounded-md border border-[var(--line)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors flex items-center justify-center gap-2"
                  >
                    <FaMobileAlt className="w-3.5 h-3.5" />
                    Make a wallpaper
                  </Link>
                  <p className="mt-3 text-xs text-[var(--muted)]/80">
                    For a phone or a computer, sized to the screen. It can keep itself up to date, so this week moves on by itself.
                  </p>
                </div>
              )}
              {!readOnly && (
                <CompareControls
                  other={other}
                  by={compareBy}
                  sharedWeeks={other ? weeksTogether(userData.birthDate, other.birthDate, today) : 0}
                  onCompare={setComparison}
                  onBy={setCompareBy}
                />
              )}
              {!readOnly && <ShareControls userData={userData} />}
              {!readOnly && <DataControls />}

              {userData.events.length > 0 && (
                <div className="card bg-[var(--surface)] border border-[var(--line)] rounded-lg p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--muted)]">
                      Recent milestones
                    </h3>
                    {!readOnly && (
                      <button
                        onClick={goBackToEvents}
                        className="text-[var(--muted)] hover:text-[var(--accent)] transition-colors"
                        title="Edit milestones"
                      >
                        <FaEdit className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="space-y-3">
                    {userData.events
                      .slice()
                      .sort((a, b) => b.startDate.getTime() - a.startDate.getTime())
                      .slice(0, 5)
                      .map(event => {
                        return (
                          <div key={event.id} className="flex items-center gap-3">
                            <span
                              className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                              style={{ backgroundColor: event.color }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium text-[var(--ink)] truncate">
                                {event.title}
                              </div>
                              <div className="text-xs text-[var(--muted)]">
                                {formatEventDates(event)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {dialog && <MilestoneDialog {...dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}
