'use client';

import React, { useRef, useState } from 'react';
import { useLifeData } from '@/contexts/LifeDataContext';
import { parseImport } from '@/utils/localStorage';
import { markBackedUp } from '@/utils/backup';
import { adoptLink, ADOPT_QUESTION, getWallpaperState } from '@/utils/wallpaperLink';

/**
 * Restore an exported calendar where there is none yet: a new device, a
 * cleared browser, or the app just added to a home screen. Those are the
 * moments a backup is for, and the Import button on the calendar page cannot
 * be reached without a calendar.
 */
export default function ImportBackup() {
  const { setUserData } = useLifeData();
  const input = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(false);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const result = parseImport(await file.text());
    setFailed(!result);
    if (!result) return;

    const { userData, skipped, wallpaper } = result;
    if (
      skipped.length > 0 &&
      !window.confirm(
        `${skipped.length} milestone${skipped.length === 1 ? '' : 's'} could not be read and will be left out: ` +
          `${skipped.join(', ')}. Import the rest?`
      )
    ) {
      return;
    }
    setUserData(userData);
    markBackedUp(userData); // the file it came from is the backup
    // It may bring its wallpaper address with it, but nothing is uploaded without a yes.
    if (wallpaper && !getWallpaperState().link && window.confirm(ADOPT_QUESTION)) adoptLink(wallpaper);
  };

  return (
    <p className="mt-3 text-xs text-[var(--muted)] text-center">
      Have a backup?{' '}
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="underline underline-offset-2 hover:text-[var(--accent)]"
      >
        Import your calendar
      </button>
      <input ref={input} type="file" accept="application/json,.json" onChange={handleFile} className="hidden" />
      {failed && (
        <span role="status" className="mt-1 block text-[var(--accent)]">
          Could not read that file.
        </span>
      )}
    </p>
  );
}
