'use client';

import React from 'react';
import { useLifeData } from '@/contexts/LifeDataContext';
import { downloadText } from '@/utils/download';

/**
 * Problems with stored data, shown above whichever page is open. They used to
 * go to the console only, so a calendar could be lost without a word.
 */
export default function DataNotice() {
  const { state, discardDamaged } = useLifeData();
  const { damaged, saveFailed } = state;
  if (!damaged && !saveFailed) return null;

  const discard = () => {
    if (window.confirm('Discard the original data? This cannot be undone.')) discardDamaged();
  };

  const linkClass = 'text-[var(--accent)] hover:underline whitespace-nowrap';

  return (
    <div role="alert" className="print-hide bg-[var(--accent-soft)] border-b border-[var(--line)] text-sm text-[var(--ink)]">
      <div className="max-w-4xl mx-auto px-4 py-3 space-y-2">
        {saveFailed && (
          <p>
            Your latest changes could not be saved in this browser. Export your calendar as JSON before closing this page.
          </p>
        )}
        {damaged && (
          <p>
            {damaged.skipped.length > 0
              ? `Some milestones could not be read and were left out: ${damaged.skipped.join(', ')}.`
              : 'Your saved calendar could not be read.'}{' '}
            The original data has been kept.{' '}
            <button
              onClick={() => downloadText(damaged.text, 'application/json', 'yliw-original-data.json')}
              className={linkClass}
            >
              Download it
            </button>{' '}
            ·{' '}
            <button onClick={discard} className={linkClass}>
              Discard it
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
