import { LifeEvent } from '@/types';

/**
 * Milestone categories. Nobody has to fill one in: it follows from the icon
 * unless it was chosen, so calendars made before categories existed have them.
 * Colours are from the milestone palette, for when the grid is coloured by
 * category instead of by milestone.
 */
export const categories = [
  { name: 'Education', color: '#33718f' },
  { name: 'Work', color: '#c9921e' },
  { name: 'Family', color: '#a63d2f' },
  { name: 'Home', color: '#8a5a3b' },
  { name: 'Travel', color: '#3f7d6a' },
  { name: 'Health', color: '#5f8a4e' },
  { name: 'Leisure', color: '#7c4d80' },
  { name: 'Other', color: '#5e7a8a' },
] as const;

export type Category = (typeof categories)[number]['name'];

export const ICONS: Partial<Record<Category, string[]>> = {
  Education: ['Graduation', 'School', 'Book'],
  Work: ['Briefcase', 'Business', 'Money', 'Trophy', 'Crown', 'Job', 'Break', 'Rocket'],
  Family: ['Love', 'Marriage', 'Baby', 'Dog', 'Cat'],
  Home: ['Home'],
  Travel: ['Car', 'Plane', 'Mountain', 'Umbrella', 'Map', 'Compass'],
  Health: ['Medical', 'Gym', 'Running'],
  Leisure: [
    'Music', 'Camera', 'Gaming', 'Art', 'Theater', 'Film', 'Microphone', 'Guitar', 'Pizza', 'Coffee', 'Wine',
  ],
};

const byIcon = new Map<string, Category>(
  categories.flatMap(({ name }) => (ICONS[name] ?? []).map((icon): [string, Category] => [icon, name]))
);

export const categoryOfIcon = (icon: string): Category => byIcon.get(icon) ?? 'Other';

/** The category a name stands for, in any case, or undefined if there is none. */
export const parseCategory = (value: unknown): Category | undefined =>
  typeof value === 'string'
    ? categories.find(c => c.name.toLowerCase() === value.trim().toLowerCase())?.name
    : undefined;

export const categoryOf = (event: Pick<LifeEvent, 'category' | 'icon'>): Category =>
  event.category ?? categoryOfIcon(event.icon);

/** How the milestones are drawn. Never changes the milestones themselves. */
export interface MilestoneView {
  hidden: ReadonlySet<Category>;
  /** One colour per category, and so a legend of at most eight entries. */
  byCategory: boolean;
}

const colorOf = (name: Category): string => categories.find(c => c.name === name)!.color;

export function applyView(events: LifeEvent[], { hidden, byCategory }: MilestoneView): LifeEvent[] {
  if (hidden.size === 0 && !byCategory) return events;
  const visible = events.filter(event => !hidden.has(categoryOf(event)));
  return byCategory ? visible.map(event => ({ ...event, color: colorOf(categoryOf(event)) })) : visible;
}

export interface LegendEntry {
  key: string;
  color: string;
  label: string;
}

/** The legend for events that have been through applyView. */
export function legendFor(events: LifeEvent[], byCategory: boolean): LegendEntry[] {
  if (!byCategory) return events.map(({ id, color, title }) => ({ key: id, color, label: title }));
  const used = new Set(events.map(categoryOf));
  return categories.filter(c => used.has(c.name)).map(({ name, color }) => ({ key: name, color, label: name }));
}
