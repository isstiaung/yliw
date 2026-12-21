'use client';

import React, { useState } from 'react';
import { UserData } from '@/types';
import { countNotBackedUp, downloadBackup, loadBackupRecord, REMIND_AFTER, snoozeBackup } from '@/utils/backup';

/** Rendered only once the calendar has loaded, so storage can be read directly. */
export default function BackupReminder({ userData }: { userData: UserData }) {
  const [record, setRecord] = useState(loadBackupRecord);
  const count = countNotBackedUp(userData, record);
  if (count < REMIND_AFTER) return null;

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg border border-[var(--line)] bg-[var(--paper)] p-4 text-sm">
      <p className="text-[var(--ink)]">
        {count} {Object.keys(userData.notes).length > 0 ? 'milestones and notes' : 'milestones'} aren&apos;t backed up.{' '}
        <span className="text-[var(--muted)]">Your calendar lives only in this browser, so keep a copy.</span>
      </p>
      <div className="flex items-center gap-4">
        <button
          onClick={() => setRecord(downloadBackup(userData))}
          className="font-medium text-[var(--accent)] hover:underline"
        >
          Download backup
        </button>
        <button onClick={() => setRecord(snoozeBackup(userData))} className="text-[var(--muted)] hover:text-[var(--ink)]">
          Not now
        </button>
      </div>
    </div>
  );
}
