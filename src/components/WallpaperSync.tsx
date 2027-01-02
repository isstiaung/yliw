'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLifeData } from '@/contexts/LifeDataContext';
import { getThemeSettingsServerSnapshot, getThemeSettingsSnapshot, subscribeThemeSettings } from '@/utils/themes';
import { readWallpaperColours } from '@/utils/wallpaperColours';
import {
  flushRemovals,
  getWallpaperServerState,
  getWallpaperState,
  needsSending,
  sendWallpaper,
  subscribeWallpaper,
} from '@/utils/wallpaperLink';
import { packWallpaperData, wallpaperDataFrom } from '@/wallpaper/data';

/** Long enough that a burst of edits is one upload. */
const WAIT_MS = 1500;

/**
 * Keeps the server's copy of a live wallpaper in step with the calendar, from
 * whichever page is open. Draws nothing. For anyone without a wallpaper
 * address it does nothing at all: no request is ever made.
 */
export default function WallpaperSync() {
  const { state } = useLifeData();
  const { link, removals } = useSyncExternalStore(subscribeWallpaper, getWallpaperState, getWallpaperServerState);
  const theme = useSyncExternalStore(subscribeThemeSettings, getThemeSettingsSnapshot, getThemeSettingsServerSnapshot);
  // Bumped when the connection comes back or the page is looked at again, to retry a failed upload.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const again = () => setAttempt(n => n + 1);
    const onVisible = () => {
      if (document.visibilityState === 'visible') again();
    };
    window.addEventListener('online', again);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', again);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const { userData, isLoading } = state;
  useEffect(() => {
    if (!link || !userData || isLoading) return;
    const data = wallpaperDataFrom(userData, readWallpaperColours());
    if (!needsSending(link, packWallpaperData(data))) return;
    const timer = setTimeout(() => {
      sendWallpaper(data).catch(() => {}); // the status says so; the next attempt retries
    }, WAIT_MS);
    return () => clearTimeout(timer);
    // `theme` is not read, but the colours on the page follow it.
  }, [link, userData, isLoading, theme, attempt]);

  const waiting = removals.length;
  useEffect(() => {
    if (waiting > 0) void flushRemovals();
  }, [waiting, attempt]);

  return null;
}
