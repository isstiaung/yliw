'use client';

import React from 'react';
import { LifeEvent } from '@/types';
import { categories, Category, categoryOf, MilestoneView } from '@/utils/categories';

interface MilestoneViewControlsProps {
  /** Every milestone, hidden ones included. */
  events: LifeEvent[];
  view: MilestoneView;
  onChange: (view: MilestoneView) => void;
}

/** Which categories the grid, the poster and the printout show, and how. */
export default function MilestoneViewControls({ events, view, onChange }: MilestoneViewControlsProps) {
  const counts = new Map<Category, number>();
  for (const event of events) counts.set(categoryOf(event), (counts.get(categoryOf(event)) ?? 0) + 1);

  const toggle = (name: Category) => {
    const hidden = new Set(view.hidden);
    if (!hidden.delete(name)) hidden.add(name);
    onChange({ ...view, hidden });
  };

  return (
    <div className="card bg-[var(--surface)] border border-[var(--line)] rounded-lg p-5">
      <h3 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--muted)] mb-4">Show</h3>
      <fieldset className="space-y-2">
        <legend className="sr-only">Categories to show</legend>
        {categories
          .filter(c => counts.has(c.name))
          .map(({ name, color }) => (
            <label key={name} className="flex items-center gap-2 text-sm text-[var(--ink)]">
              <input type="checkbox" checked={!view.hidden.has(name)} onChange={() => toggle(name)} />
              {view.byCategory && <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />}
              {name}
              <span className="ml-auto text-xs font-mono text-[var(--muted)]">{counts.get(name)}</span>
            </label>
          ))}
      </fieldset>
      <label className="mt-4 flex items-center gap-2 border-t border-[var(--line)] pt-4 text-sm text-[var(--ink)]">
        <input
          type="checkbox"
          checked={view.byCategory}
          onChange={e => onChange({ ...view, byCategory: e.target.checked })}
        />
        Colour by category
      </label>
      <p className="mt-3 text-xs text-[var(--muted)]/80">
        Also applies to the printed poster and image exports. Nothing is deleted.
      </p>
    </div>
  );
}
