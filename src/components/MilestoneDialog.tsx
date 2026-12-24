'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useLifeData } from '@/contexts/LifeDataContext';
import { LifeEvent } from '@/types';
import { formatEventDates, lastDayAt, mapDateRangeToWeeks, parseLocalDate, formatDateForInput } from '@/utils/dateCalculations';
import { categories, Category, categoryOfIcon } from '@/utils/categories';
import { eventColors } from '@/utils/eventColors';
import IconPicker from './IconPicker';
import MilestoneIcon from './MilestoneIcon';
import { MAX_EVENTS, MAX_TITLE_LENGTH } from '@/utils/limits';

interface EventFormData {
  title: string;
  startDate: string;
  endDate: string;
  ongoing: boolean;
  color: string;
  icon: string;
  /** Blank while it follows the icon. */
  category: Category | '';
}

interface MilestoneDialogProps {
  /** The milestone to edit; leave out to add a new one. */
  event?: LifeEvent;
  /** Day to start a new milestone on, when added from a square. */
  day?: Date;
  /** Called once the dialog has closed. Unmount it then. */
  onClose: () => void;
}

/**
 * Add or edit a milestone. A native <dialog>, opened with showModal(), so
 * Escape, a real focus trap, an inert background and dialog semantics all come
 * from the browser instead of being hand-rolled. Mount it to open it.
 */
export default function MilestoneDialog({ event, day, onClose }: MilestoneDialogProps) {
  const { state, addEvent, updateEvent } = useLifeData();
  const [formData, setFormData] = useState<EventFormData>(() => {
    const start = event?.startDate ?? day;
    const end = event?.endDate ?? day;
    return {
      title: event?.title ?? '',
      startDate: start ? formatDateForInput(start) : '',
      endDate: end ? formatDateForInput(end) : '',
      ongoing: event?.ongoing ?? false,
      color: event?.color ?? eventColors[0],
      icon: event?.icon ?? 'Birthday',
      category: event?.category ?? '',
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const dialogRef = useRef<HTMLDialogElement>(null);
  // A click's target is the nearest element containing both the press and the
  // release, so selecting text in a field and letting go over the backdrop
  // "clicks" the dialog itself. Only a press that started on the backdrop counts.
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // Through the browser, which hands focus back to whatever opened the dialog.
  const close = () => dialogRef.current?.close();

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value,
      // Auto-fill end date to match start date while end date is empty
      ...(name === 'startDate' && !prev.endDate ? { endDate: value } : {}),
    }));

    if (errors[name]) {
      setErrors(prev => ({
        ...prev,
        [name]: ''
      }));
    }
  };

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.title.trim()) {
      newErrors.title = 'Title is required';
    } else if (!event && state.userData && state.userData.events.length >= MAX_EVENTS) {
      newErrors.title = `A calendar holds at most ${MAX_EVENTS.toLocaleString()} milestones`;
    }

    if (!formData.startDate) {
      newErrors.startDate = 'Start date is required';
    }

    const today = formatDateForInput(new Date());
    const endsOn = formData.ongoing ? today : formData.endDate;

    if (!endsOn) {
      newErrors.endDate = 'End date is required';
    }

    if (formData.startDate && endsOn) {
      const startDate = parseLocalDate(formData.startDate);
      const endDate = parseLocalDate(endsOn);

      if (endDate < startDate) {
        if (formData.ongoing) newErrors.startDate = 'An ongoing milestone cannot start in the future';
        else newErrors.endDate = 'End date cannot be before start date';
      }

      if (state.userData) {
        const birthDate = state.userData.birthDate;
        // The birthday at the end age is the first day off the grid.
        const maxDate = lastDayAt(birthDate, state.userData.endAge);
        
        if (startDate < birthDate) {
          newErrors.startDate = 'Start date cannot be before your birth date';
        }
        
        if (!formData.ongoing && endDate > maxDate) {
          newErrors.endDate = `End date cannot be after age ${state.userData.endAge}`;
        }
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!validateForm() || !state.userData) {
      return;
    }

    const eventData = {
      title: formData.title.trim(),
      startDate: parseLocalDate(formData.startDate),
      endDate: formData.ongoing ? parseLocalDate(formatDateForInput(new Date())) : parseLocalDate(formData.endDate),
      ...(formData.ongoing ? { ongoing: true } : {}),
      color: formData.color,
      icon: formData.icon,
      ...(formData.category ? { category: formData.category } : {}),
    };

    if (event) {
      const weekRange = mapDateRangeToWeeks(
        state.userData.birthDate,
        eventData.startDate,
        eventData.endDate
      );
      
      const updatedEvent: LifeEvent = {
        ...eventData,
        id: event.id,
        startWeekNumber: weekRange.startWeek,
        endWeekNumber: weekRange.endWeek,
      };
      updateEvent(updatedEvent);
    } else {
      addEvent(eventData);
    }

    close();
  };

  const inputClass = (hasError: boolean) =>
    `w-full px-4 py-3 bg-[var(--surface)] border rounded-md text-[var(--ink)] placeholder:text-[var(--muted)]/60 outline-none transition-shadow disabled:opacity-50 focus:ring-2 focus:ring-[var(--accent)]/30 focus:border-[var(--accent)] ${
      hasError ? 'border-[var(--accent)]' : 'border-[var(--line)]'
    }`;

  return (
    // Click-outside-to-close is a mouse convenience; its keyboard
    // equivalent is Escape, which a modal <dialog> handles natively. The
    // rules below can't see that, so they are disabled for this element only.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby="milestone-dialog-title"
      onClose={onClose}
      // Clicks on the backdrop target the dialog itself; the panel's
      // padding lives on the inner div so its content never does.
      onPointerDown={e => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={e => {
        if (pressedBackdrop.current && e.target === e.currentTarget) close();
      }}
      className="modal-panel card bg-[var(--surface)] text-[var(--ink)] rounded-xl shadow-[var(--shadow-card-lg)] w-full max-w-2xl max-h-[90vh] overflow-y-auto p-0 m-auto border-0 backdrop:bg-black/40 backdrop:backdrop-blur-sm"
    >
        <div className="p-6 sm:p-8">
          <div className="flex items-center justify-between mb-6">
            <h2 id="milestone-dialog-title" className="font-display text-2xl text-[var(--ink)]">
              {event ? 'Edit milestone' : 'New milestone'}
            </h2>
            <button
              onClick={close}
              className="text-[var(--muted)] hover:text-[var(--ink)] text-2xl leading-none"
              aria-label="Close"
            >
              ×
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="title" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                Title
              </label>
              <input
                type="text"
                id="title"
                name="title"
                maxLength={MAX_TITLE_LENGTH}
                value={formData.title}
                onChange={handleInputChange}
                className={inputClass(!!errors.title)}
                placeholder="e.g. University, Marriage, Career at Google"
              />
              {errors.title && <p className="mt-1 text-sm text-[var(--accent)]">{errors.title}</p>}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="startDate" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                  Start date
                </label>
                <input
                  type="date"
                  id="startDate"
                  name="startDate"
                  value={formData.startDate}
                  onChange={handleInputChange}
                  className={inputClass(!!errors.startDate)}
                />
                {errors.startDate && <p className="mt-1 text-sm text-[var(--accent)]">{errors.startDate}</p>}
              </div>

              <div>
                <label htmlFor="endDate" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                  End date
                </label>
                <input
                  type="date"
                  id="endDate"
                  name="endDate"
                  value={formData.ongoing ? '' : formData.endDate}
                  disabled={formData.ongoing}
                  onChange={handleInputChange}
                  className={inputClass(!!errors.endDate)}
                />
                {errors.endDate && <p className="mt-1 text-sm text-[var(--accent)]">{errors.endDate}</p>}
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-[var(--ink)]">
              <input
                type="checkbox"
                checked={formData.ongoing}
                onChange={e => {
                  const ongoing = e.target.checked;
                  setFormData(prev => ({ ...prev, ongoing }));
                  setErrors({});
                }}
              />
              Still going
            </label>

            <p className="text-sm text-[var(--muted)]">
              {formData.ongoing
                ? 'It fills one more square each week until you give it an end date.'
                : 'For a single-day event, use the same date for both.'}
            </p>

            <fieldset>
              <legend className="block text-sm font-medium text-[var(--ink)] mb-2">
                Colour
              </legend>
              <div className="flex flex-wrap gap-2">
                {eventColors.map(color => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, color }))}
                    className={`w-9 h-9 rounded-md transition-transform ${
                      formData.color === color
                        ? 'ring-2 ring-offset-2 ring-offset-[var(--surface)] ring-[var(--ink)] scale-110'
                        : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: color }}
                    aria-label={`Colour ${color}`}
                    aria-pressed={formData.color === color}
                  />
                ))}
              </div>
            </fieldset>

            <div>
              <IconPicker
                selectedIcon={formData.icon}
                onIconSelect={(iconName) => setFormData(prev => ({ ...prev, icon: iconName }))}
              />
            </div>

            <div>
              <label htmlFor="category" className="block text-sm font-medium text-[var(--ink)] mb-1.5">
                Category
              </label>
              <select
                id="category"
                value={formData.category}
                onChange={e => setFormData(prev => ({ ...prev, category: e.target.value as Category | '' }))}
                className={inputClass(false)}
              >
                <option value="">From the icon ({categoryOfIcon(formData.icon)})</option>
                {categories.map(({ name }) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </div>

            {/* Preview */}
            <div className="bg-[var(--paper)] border border-[var(--line)] rounded-lg p-4">
              <div className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--muted)] mb-3">Preview</div>
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-full flex items-center justify-center text-white"
                  style={{ backgroundColor: formData.color }}
                >
                  <MilestoneIcon name={formData.icon} className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-medium text-[var(--ink)]">
                    {formData.title || 'Event title'}
                  </div>
                  <div className="text-sm text-[var(--muted)]">
                    {formData.startDate && (formData.ongoing || formData.endDate)
                        ? formatEventDates({
                            startDate: parseLocalDate(formData.startDate),
                            endDate: parseLocalDate(formData.endDate || formData.startDate),
                            ongoing: formData.ongoing,
                          })
                        : 'Select dates'}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={close}
                className="flex-1 px-4 py-3 border border-[var(--line)] text-[var(--ink)] rounded-md font-medium hover:bg-[var(--paper)] transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 bg-[var(--ink)] text-[var(--paper)] px-4 py-3 rounded-md font-medium hover:bg-[var(--accent)] transition-colors"
              >
                {event ? 'Save milestone' : 'Add milestone'}
              </button>
            </div>
          </form>
        </div>
    </dialog>
  );
}
