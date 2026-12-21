'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { formatDateForInput, parseLocalDate } from './dateCalculations';

const CHECK_EVERY_MS = 60_000;

const subscribe = (onChange: () => void) => {
  const timer = setInterval(onChange, CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', onChange);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onChange);
  };
};
const today = () => formatDateForInput(new Date());

/**
 * Midnight today, and a new value when the day changes: an installed app can
 * stay open for weeks, and "this week" has to move while it does.
 */
export function useToday(): Date {
  const day = useSyncExternalStore(subscribe, today, today);
  return useMemo(() => parseLocalDate(day), [day]);
}
