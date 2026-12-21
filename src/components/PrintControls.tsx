'use client';

import React, { useEffect, useState } from 'react';
import { PrintSize } from '@/types';
import { printConfigs, applyPrintStyles, removePrintStyles } from '@/utils/printStyles';
import { FaPrint } from 'react-icons/fa';

interface PrintControlsProps {
  /** Years on the calendar: spans past 90 print with smaller squares. */
  years: number;
  className?: string;
}

export default function PrintControls({ years, className = '' }: PrintControlsProps) {
  const [selectedSize, setSelectedSize] = useState<PrintSize>('A4');

  // The rules are all inside @media print, so they can stay in the page for as
  // long as the calendar is open. Injecting them only around the button's
  // print() call left Ctrl/Cmd+P printing the whole screen, sidebar and all,
  // and a timer to remove them could fire while a non-blocking print dialog
  // (Safari, mobile) was still laying out the page.
  useEffect(() => {
    applyPrintStyles(selectedSize, years);
  }, [selectedSize, years]);

  useEffect(() => removePrintStyles, []);

  const handleSizeChange = (size: PrintSize) => {
    setSelectedSize(size);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className={`card bg-[var(--surface)] border border-[var(--line)] rounded-lg p-5 ${className}`}>
      <h3 className="text-xs font-mono uppercase tracking-[0.18em] text-[var(--muted)] mb-4">
        Print
      </h3>

      <fieldset className="mb-4">
        <legend className="block text-sm font-medium text-[var(--ink)] mb-2">
          Paper size
        </legend>
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(printConfigs).map(([size, config]) => (
            <button
              key={size}
              onClick={() => handleSizeChange(size as PrintSize)}
              aria-pressed={selectedSize === size}
              className={`p-2.5 text-sm border rounded-md transition-colors ${
                selectedSize === size
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--line)] hover:border-[var(--muted)]/50 text-[var(--ink)]'
              }`}
            >
              <div className="font-medium">{size}</div>
              <div className="text-[10px] text-[var(--muted)]">
                {config.width} × {config.height}
              </div>
            </button>
          ))}
        </div>
      </fieldset>

      <button
        onClick={handlePrint}
        className="w-full bg-[var(--ink)] text-[var(--paper)] px-4 py-3 rounded-md font-medium hover:bg-[var(--accent)] transition-colors flex items-center justify-center gap-2"
      >
        <FaPrint className="w-3.5 h-3.5" />
        Print {selectedSize}
      </button>

      <div className="mt-4 p-3 bg-[var(--paper)] border border-[var(--line)] rounded-md">
        <ul className="text-xs space-y-1 text-[var(--muted)]">
          <li className="text-[var(--ink)] font-medium">Enable “Background graphics” to keep colours.</li>
          <li>Set paper to {selectedSize}, portrait, margins “Default”.</li>
          <li>Choose “Save as PDF” to export a file.</li>
          <li>A4 and A3 suit most home printers; A0–A2 are poster sizes.</li>
          <li>The poster prints in your current theme — pick a light one to save ink.</li>
        </ul>
      </div>
    </div>
  );
}
