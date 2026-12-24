'use client';

import React, { useState } from 'react';
import { useLifeData } from '@/contexts/LifeDataContext';
import { LifeEvent } from '@/types';
import { formatEventDates } from '@/utils/dateCalculations';
import { eventColors } from '@/utils/eventColors';
import MilestoneDialog from './MilestoneDialog';
import BackupReminder from './BackupReminder';
import CsvImport from './CsvImport';
import MilestoneIcon from './MilestoneIcon';
import { FaPlus, FaEdit, FaTrash, FaEye } from 'react-icons/fa';
import { useRouter } from 'next/navigation';

export default function EventForm() {
  const { state, deleteEvent, restoreEvent, setPhase } = useLifeData();
  const router = useRouter();
  /** The open dialog: `{}` to add, or the milestone being edited. */
  const [dialog, setDialog] = useState<{ event?: LifeEvent } | null>(null);

  /** The last deleted milestone and where it was, for as long as undo is offered. */
  const [deleted, setDeleted] = useState<{ event: LifeEvent; index: number } | null>(null);

  const handleDeleteEvent = (event: LifeEvent) => {
    const index = state.userData?.events.findIndex(e => e.id === event.id) ?? -1;
    deleteEvent(event.id);
    setDeleted({ event, index: index === -1 ? Infinity : index });
  };

  const undoDelete = () => {
    if (deleted) restoreEvent(deleted.event, deleted.index);
    setDeleted(null);
  };

  const proceedToCalendar = () => {
    router.push("/calendar");
  };

  if (!state.userData) {
    return null;
  }

  return (
    <div className="min-h-screen bg-[var(--paper)] paper-grain p-4 sm:p-8">
      <div className="max-w-4xl mx-auto">
        <div className="card rise-in bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-[var(--shadow-card)] p-8 sm:p-10">
          <div className="mb-8">
            <p className="text-xs font-mono uppercase tracking-[0.2em] text-[var(--accent)] mb-3">
              Step two
            </p>
            <h1 className="font-display text-3xl text-[var(--ink)] mb-1">
              {state.userData.name}&apos;s milestones
            </h1>
            <p className="text-[var(--muted)]">
              Mark the chapters and moments that shape your weeks.{' '}
              <button
                onClick={() => setPhase('setup')}
                className="text-[var(--accent)] hover:underline whitespace-nowrap"
              >
                Edit your details
              </button>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 mb-3">
            <button
              onClick={() => setDialog({})}
              className="bg-[var(--ink)] text-[var(--paper)] px-5 py-2.5 rounded-md font-medium hover:bg-[var(--accent)] transition-colors flex items-center gap-2"
            >
              <FaPlus className="w-3.5 h-3.5" />
              Add milestone
            </button>
            <button
              onClick={proceedToCalendar}
              className="px-5 py-2.5 rounded-md font-medium border border-[var(--line)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors flex items-center gap-2"
            >
              <FaEye className="w-3.5 h-3.5" />
              View life calendar
            </button>
            <div className="h-5 w-px bg-[var(--line)] hidden sm:block" />
            <CsvImport />
          </div>

          <BackupReminder userData={state.userData} />

          {state.userData.events.length > 0 ? (
            <div>
              <h2 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--muted)] mb-4">
                {state.userData.events.length} milestone{state.userData.events.length === 1 ? '' : 's'}
              </h2>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {state.userData.events
                  .slice()
                  .sort((a, b) => a.startDate.getTime() - b.startDate.getTime())
                  .map(event => {
                    return (
                      <div
                        key={event.id}
                        className="group bg-[var(--paper)] rounded-lg p-4 border border-[var(--line)] hover:border-[var(--muted)]/40 transition-colors"
                      >
                        <div className="flex items-start justify-between mb-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {event.icon && (
                              <div
                                className="w-8 h-8 rounded-full flex items-center justify-center text-white flex-shrink-0"
                                style={{ backgroundColor: event.color }}
                              >
                                <MilestoneIcon name={event.icon} className="w-4 h-4" />
                              </div>
                            )}
                            <h3 className="font-medium text-[var(--ink)] truncate">{event.title}</h3>
                          </div>
                          <div className="flex gap-1 opacity-60 group-hover:opacity-100 transition-opacity">
                            <button
                              onClick={() => setDialog({ event })}
                              className="p-1.5 text-[var(--muted)] hover:text-[var(--accent)] transition-colors"
                              title="Edit event"
                            >
                              <FaEdit className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => handleDeleteEvent(event)}
                              className="p-1.5 text-[var(--muted)] hover:text-[var(--accent)] transition-colors"
                              title="Delete event"
                            >
                              <FaTrash className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <p className="text-sm text-[var(--muted)]">
                          {formatEventDates(event)}
                        </p>
                        <p className="text-xs font-mono text-[var(--muted)]/70 mt-1">
                          {event.startWeekNumber === event.endWeekNumber
                            ? `week ${event.startWeekNumber}`
                            : `weeks ${event.startWeekNumber}–${event.endWeekNumber}`}
                        </p>
                      </div>
                    );
                  })}
              </div>
            </div>
          ) : (
            <div className="border border-dashed border-[var(--line)] rounded-lg py-14 px-6 text-center">
              <div className="mx-auto mb-4 flex w-fit gap-1.5" aria-hidden="true">
                {eventColors.slice(0, 5).map(color => (
                  <span key={color} className="h-3 w-3 rounded-[2px]" style={{ background: color }} />
                ))}
              </div>
              <p className="font-medium text-[var(--ink)] mb-1">No milestones yet</p>
              <p className="text-sm text-[var(--muted)]">
                Add the chapters that shaped your weeks — school, moves, people, adventures.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* No timer: undo stays until it is used, dismissed, or the page is left. */}
      {deleted && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-3 pointer-events-none">
          <div
            role="status"
            className="pointer-events-auto mx-auto w-fit max-w-full flex items-center gap-4 rounded-lg bg-[var(--ink)] text-[var(--paper)] px-4 py-3 text-sm shadow-[var(--shadow-card-lg)]"
          >
            <span className="truncate">Deleted “{deleted.event.title}”</span>
            <button onClick={undoDelete} className="font-medium underline underline-offset-2">
              Undo
            </button>
            <button onClick={() => setDeleted(null)} aria-label="Dismiss" className="opacity-70 hover:opacity-100">
              ×
            </button>
          </div>
        </div>
      )}

      {dialog && <MilestoneDialog event={dialog.event} onClose={() => setDialog(null)} />}
    </div>
  );
}
