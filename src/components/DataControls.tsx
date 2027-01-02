'use client';

import React, { useRef, useState } from 'react';
import { FaDownload, FaUpload } from 'react-icons/fa';
import { useLifeData } from '@/contexts/LifeDataContext';
import StorageStatus from './StorageStatus';
import { parseImport } from '@/utils/localStorage';
import { downloadBackup, loadBackupRecord, markBackedUp } from '@/utils/backup';
import { adoptLink, ADOPT_QUESTION, getWallpaperState } from '@/utils/wallpaperLink';

export default function DataControls({ className = '' }: { className?: string }) {
  const { state, setUserData } = useLifeData();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [record, setRecord] = useState(loadBackupRecord);
  const [message, setMessage] = useState<string | null>(null);

  const handleExport = () => {
    if (!state.userData) return;
    setRecord(downloadBackup(state.userData));
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const result = parseImport(await file.text());
    if (!result) {
      setMessage('Could not read that file.');
      return;
    }

    const { userData, skipped, wallpaper } = result;
    const left = skipped.length
      ? ` ${skipped.length} milestone${skipped.length === 1 ? '' : 's'} could not be read and will be left out: ${skipped.join(', ')}.`
      : '';
    if (
      !window.confirm(
        `Replace your calendar with ${userData.name}'s, which has ${userData.events.length} ` +
          `milestone${userData.events.length === 1 ? '' : 's'}? Your current calendar will be lost.${left}`
      )
    ) {
      return;
    }
    setUserData(userData);
    setRecord(markBackedUp(userData)); // the file it came from is the backup
    // A wallpaper address in the file is taken up only where this browser has none, and only with a yes.
    const adopted = Boolean(wallpaper) && !getWallpaperState().link && window.confirm(ADOPT_QUESTION) && adoptLink(wallpaper);
    setMessage(adopted ? 'Imported successfully, with your wallpaper address.' : 'Imported successfully.');
  };

  return (
    <div className={`card bg-[var(--surface)] border border-[var(--line)] rounded-lg p-5 ${className}`}>
      <h3 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--muted)] mb-4">
        Your data
      </h3>
      <div className="space-y-2">
        <button
          onClick={handleExport}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md border border-[var(--line)] text-[var(--ink)] font-medium hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
        >
          <FaDownload className="w-3.5 h-3.5" />
          Export JSON
        </button>
        <button
          onClick={() => fileInputRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md border border-[var(--line)] text-[var(--ink)] font-medium hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
        >
          <FaUpload className="w-3.5 h-3.5" />
          Import JSON
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImport}
          className="hidden"
        />
      </div>
      {message && (
        <p role="status" className="mt-3 text-xs text-[var(--muted)]">{message}</p>
      )}
      <p className="mt-3 text-xs text-[var(--muted)]/70">
        Back up your calendar or move it between devices.{' '}
        {record.savedOn ? `Last backup: ${new Date(record.savedOn).toLocaleDateString()}.` : 'No backup yet.'}
      </p>
      <StorageStatus />
    </div>
  );
}
