'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLifeData } from '@/contexts/LifeDataContext';
import { getThemeSettingsServerSnapshot, getThemeSettingsSnapshot, subscribeThemeSettings } from '@/utils/themes';
import { readWallpaperColours } from '@/utils/wallpaperColours';
import {
  flushRemovals,
  getSendStatus,
  getServerSendStatus,
  getWallpaperServerState,
  getWallpaperState,
  needsSending,
  sendWallpaper,
  subscribeSendStatus,
  subscribeWallpaper,
} from '@/utils/wallpaperLink';
import { packWallpaperData, wallpaperDataFrom } from '@/wallpaper/data';

/** Long enough that a burst of edits is one upload. */
const WAIT_MS = 1500;
/** How long after a failed upload to try again, if nothing else prompts it first. */
const RETRY_MS = 60_000;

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

  // A server fault or "too many requests" comes with no event to retry on.
  const sendStatus = useSyncExternalStore(subscribeSendStatus, getSendStatus, getServerSendStatus);
  useEffect(() => {
    if (sendStatus !== 'failed') return;
    const timer = setTimeout(() => setAttempt(n => n + 1), RETRY_MS);
    return () => clearTimeout(timer);
  }, [sendStatus, attempt]);

  /**
   * A tab uploads what changed in that tab, and what it found unsent when it
   * opened. It does not upload merely because the server's copy differs from
   * its own view: two tabs that disagree, over anything at all, would each
   * then correct the other for as long as both stayed open.
   */
  const seen = useRef<{ secret: string; packed: string } | null>(null);
  const owed = useRef(false);

  const { userData, isLoading } = state;
  useEffect(() => {
    if (!link || !userData || isLoading) return;
    const data = wallpaperDataFrom(userData, readWallpaperColours());
    const packed = packWallpaperData(data);
    if (seen.current?.secret !== link.secret || seen.current.packed !== packed) {
      seen.current = { secret: link.secret, packed };
      owed.current = true;
    }
    if (!owed.current) return;
    if (!needsSending(link, packed)) {
      owed.current = false;
      return;
    }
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
