import { describe, it, expect } from 'vitest';
import { ICONS, applyView, categoryOf, legendFor, parseCategory } from './categories';
import { iconOptions } from './icons';
import { LifeEvent } from '@/types';

const event = (id: string, icon: string, category?: LifeEvent['category']): LifeEvent => ({
  id, title: id, icon, category, color: '#111111', startDate: new Date(2020, 0, 1), endDate: new Date(2020, 0, 1),
  startWeekNumber: 0, endWeekNumber: 0,
});
const events = [event('Uni', 'Graduation'), event('Job', 'Briefcase'), event('Job 2', 'Star', 'Work')];

describe('milestone categories', () => {
  it('follow from the icon unless one was chosen', () => {
    expect(events.map(categoryOf)).toEqual(['Education', 'Work', 'Work']);
    expect(categoryOf(event('x', 'Not an icon'))).toBe('Other');
  });

  it('only name icons that exist', () => {
    const known = iconOptions.map(o => o.name);
    expect(Object.values(ICONS).flat().filter(icon => !known.includes(icon))).toEqual([]);
  });

  it('are read in any case, and unknown ones are ignored', () => {
    expect(parseCategory(' travel ')).toBe('Travel');
    expect(parseCategory('constructor')).toBeUndefined();
    expect(parseCategory(3)).toBeUndefined();
  });

  it('can be hidden from the grid', () => {
    expect(applyView(events, { hidden: new Set(['Work']), byCategory: false }).map(e => e.id)).toEqual(['Uni']);
  });

  it('shorten the legend when they set the colour, without changing the milestones', () => {
    const view = applyView(events, { hidden: new Set(), byCategory: true });
    expect(legendFor(view, true).map(l => l.label)).toEqual(['Education', 'Work']);
    expect(view[1].color).toBe(view[2].color);
    expect(events[1].color).toBe('#111111');
    expect(legendFor(events, false)).toHaveLength(3);
  });
});
