'use client';

import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { MAX_NOTE_LENGTH } from '@/utils/notes';

interface NoteEditorProps {
  initial: string;
  onSave: (text: string) => void;
}

/**
 * The note for one week. Give it a `key` per week. Saving on every keystroke
 * would redraw 4,680 squares each time, so it saves when it loses focus, when
 * it goes away (Escape, or moving to another week), and when the page is hidden
 * or left. That last save has to reach storage before the handler returns: a
 * reload or a closed tab runs nothing afterwards, so it is flushed through
 * React synchronously rather than left for the next render.
 */
export default function NoteEditor({ initial, onSave }: NoteEditorProps) {
  const [text, setText] = useState(initial);
  const latest = useRef({ text: initial, saved: initial, onSave });

  // The stored note can change underneath an open box: another tab, or an
  // import. Show the new one, unless something typed here is not saved yet,
  // which then wins when the box is left.
  const [shown, setShown] = useState(initial);
  if (initial !== shown) {
    setShown(initial);
    if (text.trim() === shown.trim()) setText(initial);
  }

  useEffect(() => {
    latest.current.text = text;
    latest.current.onSave = onSave;
  }, [text, onSave]);

  useEffect(() => {
    latest.current.saved = initial;
  }, [initial]);

  const [flush] = useState(() => () => {
    const { text: current, saved, onSave: save } = latest.current;
    if (current.trim() === saved.trim()) return;
    latest.current.saved = current;
    save(current);
  });

  useEffect(() => {
    const flushNow = () => flushSync(flush);
    document.addEventListener('visibilitychange', flushNow);
    window.addEventListener('pagehide', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', flushNow);
      window.removeEventListener('pagehide', flushNow);
      flush();
    };
  }, [flush]);

  return (
    <textarea
      aria-label="Note for this week"
      value={text}
      onChange={e => setText(e.target.value)}
      onBlur={flush}
      rows={2}
      // A longer joined note stays whole; the limit is for typing.
      maxLength={Math.max(MAX_NOTE_LENGTH, initial.length)}
      placeholder="Add a note: what happened this week?"
      className="w-full resize-none rounded-md border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-base sm:text-sm text-[var(--ink)] placeholder:text-[var(--muted)]/70 outline-none focus:border-[var(--accent)]"
    />
  );
}
