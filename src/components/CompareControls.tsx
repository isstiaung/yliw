'use client';

import React, { useState } from 'react';
import { UserData } from '@/types';
import { decodeShareFragment, parseFragment, ShareLinkError } from '@/utils/shareLink';
import { FaUserFriends } from 'react-icons/fa';

/** Line the two lives up by the calendar, or by how old each person was. */
export type CompareBy = 'date' | 'age';

interface CompareControlsProps {
  other: UserData | null;
  by: CompareBy;
  /** Weeks both have been alive. */
  sharedWeeks: number;
  onCompare: (other: UserData | null) => void;
  onBy: (by: CompareBy) => void;
}

/**
 * Lay someone else's calendar over this one, from the share link they sent.
 * It is held in memory only: nothing of theirs is stored or mixed in.
 */
export default function CompareControls({ other, by, sharedWeeks, onCompare, onBy }: CompareControlsProps) {
  const [link, setLink] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fragment = link.includes('#') ? parseFragment(link.trim().slice(link.trim().indexOf('#'))) : null;
  const locked = fragment?.kind === 'encrypted';

  const compare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fragment) {
      setError('That is not a share link. Ask them to press Create link on their calendar.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onCompare(await decodeShareFragment(fragment, passphrase));
      setLink('');
      setPassphrase('');
    } catch (cause) {
      setError(cause instanceof ShareLinkError ? cause.message : 'This link could not be opened.');
    } finally {
      setBusy(false);
    }
  };

  const inputClass = 'w-full px-3 py-2 rounded-md border border-[var(--line)] bg-[var(--paper)] text-sm text-[var(--ink)]';
  const buttonClass =
    'w-full px-4 py-2.5 rounded-md border border-[var(--line)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors flex items-center justify-center gap-2 disabled:opacity-60';

  return (
    <div className="card bg-[var(--surface)] border border-[var(--line)] rounded-lg p-5">
      <h3 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--muted)] mb-4">Compare</h3>
      {other ? (
        <div className="space-y-3 text-sm text-[var(--ink)]">
          <p>
            {other.name}&apos;s milestones fill the lower corner of each square.{' '}
            {sharedWeeks > 0 && <>You have been alive together for {sharedWeeks.toLocaleString()} weeks.</>}
          </p>
          <fieldset className="space-y-1.5">
            <legend className="text-xs text-[var(--muted)] mb-1.5">Line up by</legend>
            {([['date', 'The same date'], ['age', 'The same age']] as const).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2">
                <input type="radio" name="compare-by" checked={by === value} onChange={() => onBy(value)} />
                {label}
              </label>
            ))}
          </fieldset>
          <button onClick={() => onCompare(null)} className={buttonClass}>
            Stop comparing
          </button>
        </div>
      ) : (
        <form onSubmit={compare} className="space-y-3">
          <label htmlFor="compare-link" className="sr-only">Link to compare</label>
          <input
            id="compare-link"
            value={link}
            onChange={e => {
              setLink(e.target.value);
              setError(null);
            }}
            placeholder="Paste the link they sent you"
            autoComplete="off"
            className={inputClass}
          />
          {locked && (
            <>
              <label htmlFor="compare-passphrase" className="sr-only">Passphrase for their link</label>
              <input
                id="compare-passphrase"
                type="password"
                autoComplete="off"
                value={passphrase}
                onChange={e => setPassphrase(e.target.value)}
                placeholder="Passphrase"
                className={inputClass}
              />
            </>
          )}
          <button type="submit" disabled={busy || !link.trim() || (locked && !passphrase)} className={buttonClass}>
            <FaUserFriends className="w-3.5 h-3.5" />
            {busy ? 'Opening…' : 'Compare'}
          </button>
          {error && <p role="alert" className="text-xs text-[var(--accent)]">{error}</p>}
          <p className="text-xs text-[var(--muted)]/80">
            See a partner&apos;s or parent&apos;s life over your own. Their calendar is not saved here.
          </p>
        </form>
      )}
    </div>
  );
}
