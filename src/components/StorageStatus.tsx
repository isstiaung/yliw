'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import {
  canInstall, install, isInstalled, isPersisted, isSafari, requestPersistence, subscribeInstall,
} from '@/utils/storageProtection';

/** Whether this browser has promised to keep the calendar, and what helps if not. */
export default function StorageStatus() {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const installable = useSyncExternalStore(subscribeInstall, canInstall, () => false);

  // Opening the calendar covers those who made theirs before this existed.
  useEffect(() => {
    let cancelled = false;
    requestPersistence()
      .then(isPersisted)
      .then(result => !cancelled && setPersisted(result));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mt-3 space-y-2 text-xs text-[var(--muted)]">
      {persisted === true && <p>This browser will keep your calendar until you clear it yourself.</p>}
      {persisted === false && (
        <p>This browser may clear your calendar if you don&apos;t visit for a while, so keep a backup.</p>
      )}
      {installable && (
        <button onClick={install} className="text-[var(--accent)] hover:underline">
          Install as an app
        </button>
      )}
      {isSafari() && !isInstalled() && (
        <p>
          In Safari, Share → Add to Home Screen (or Add to Dock) makes it an app. The app starts empty, so export your
          calendar first and import it there.
        </p>
      )}
    </div>
  );
}
