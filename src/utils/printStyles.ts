import { PrintSize, PrintConfig } from '@/types';

// Box sizes are tuned so a full 52 × 90 grid (the worst case) fits the
// printable area with room for the title, legend and stats. Bigger paper →
// bigger squares, so the poster actually fills the sheet.
export const printConfigs: Record<PrintSize, PrintConfig> = {
  A0: {
    size: 'A0',
    widthMm: 841,
    heightMm: 1189,
    width: '33.1in',
    height: '46.8in',
    boxSize: '40px',
    gap: '3px',
    fontSize: '28pt',
    rootSize: '30px'
  },
  A1: {
    size: 'A1',
    widthMm: 594,
    heightMm: 841,
    width: '23.4in',
    height: '33.1in',
    boxSize: '28px',
    gap: '2px',
    fontSize: '22pt',
    rootSize: '24px'
  },
  A2: {
    size: 'A2',
    widthMm: 420,
    heightMm: 594,
    width: '16.5in',
    height: '23.4in',
    boxSize: '19px',
    gap: '1.5px',
    fontSize: '16pt',
    rootSize: '19px'
  },
  A3: {
    size: 'A3',
    widthMm: 297,
    heightMm: 420,
    width: '11.7in',
    height: '16.5in',
    boxSize: '12px',
    gap: '1px',
    fontSize: '12pt',
    rootSize: '16px'
  },
  A4: {
    size: 'A4',
    widthMm: 210,
    heightMm: 297,
    width: '8.3in',
    height: '11.7in',
    boxSize: '7px',
    gap: '0.75px',
    fontSize: '9pt',
    rootSize: '14px'
  },
  A5: {
    size: 'A5',
    widthMm: 148,
    heightMm: 210,
    width: '5.8in',
    height: '8.3in',
    boxSize: '5px',
    gap: '0.5px',
    fontSize: '7pt',
    rootSize: '9px'
  }
};

/** The span the box sizes above are tuned for. Longer lives shrink to fit. */
const TUNED_YEARS = 90;

export function generatePrintCSS(printSize: PrintSize, years: number = TUNED_YEARS): string {
  const config = printConfigs[printSize];
  const scale = Math.min(1, TUNED_YEARS / years);
  const scaled = (px: string) => `${+(parseFloat(px) * scale).toFixed(3)}px`;

  return `
    @media print {
      /* Millimetres, not names: CSS only defines A3 to A5, and a browser drops
         the whole declaration for "A2", falling back to its default paper. */
      @page {
        size: ${config.widthMm}mm ${config.heightMm}mm;
        margin: 0.4in;
      }

      * {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
        color-adjust: exact !important;
      }

      html {
        font-size: ${config.rootSize} !important;
      }

      body {
        line-height: 1.2;
      }

      /* Paper from A3 up is wide enough to trigger the desktop layout, which
         reserves a column for the (hidden) sidebar and caps the page width. */
      .calendar-page {
        max-width: none !important;
        padding: 0 !important;
      }

      .calendar-columns {
        display: block !important;
      }

      .life-calendar-container {
        page-break-inside: avoid !important;
        break-inside: avoid !important;
        padding: 0 !important;
        border: none !important;
        box-shadow: none !important;
      }

      /* The single source of truth: every box AND every grid track reads
         these, so resizing here scales the whole layout coherently. */
      .life-grid {
        overflow: visible !important;
        --week-size: ${scaled(config.boxSize)} !important;
        --week-gap: ${scaled(config.gap)} !important;
      }

      .week-box {
        background-color: var(--bg-color) !important;
        border: 0.5px solid var(--border-color) !important;
      }

      /* Hide interactive chrome — keep only the printable poster */
      .print-hide {
        display: none !important;
      }

      .print-show {
        display: block !important;
      }

      .title {
        font-size: ${config.fontSize} !important;
        margin-bottom: 4px !important;
      }

      .subtitle {
        font-size: calc(${config.fontSize} * 0.42) !important;
        display: block !important;
        margin-bottom: 6px !important;
      }

      .quote {
        font-size: calc(${config.fontSize} * 0.55) !important;
        margin-top: 10px !important;
        padding-top: 10px !important;
      }

      /* Compact the surrounding chrome so the grid reliably fits one
         page even at the 52 × 90 worst case with a wrapped legend. */
      .calendar-head {
        margin-bottom: 10px !important;
      }

      .legend {
        margin-bottom: 10px !important;
        gap: 4px 14px !important;
      }

      .life-stats {
        margin-top: 12px !important;
        padding-top: 10px !important;
      }
    }
  `;
}

export function applyPrintStyles(printSize: PrintSize, years?: number): void {
  // Remove existing print styles
  const existingStyle = document.getElementById('print-styles');
  if (existingStyle) {
    existingStyle.remove();
  }
  
  // Add new print styles
  const style = document.createElement('style');
  style.id = 'print-styles';
  style.textContent = generatePrintCSS(printSize, years);
  document.head.appendChild(style);
}

export function removePrintStyles(): void {
  const existingStyle = document.getElementById('print-styles');
  if (existingStyle) {
    existingStyle.remove();
  }
}
