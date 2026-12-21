import { describe, it, expect } from 'vitest';
import { generatePrintCSS, printConfigs } from './printStyles';
import { PrintSize } from '@/types';

const sizes = Object.keys(printConfigs) as PrintSize[];
const pxOf = (css: string, name: string) => parseFloat(css.match(new RegExp(`${name}: ([\\d.]+)px`))![1]);

describe('generatePrintCSS', () => {
  // CSS has no "A0", "A1" or "A2": browsers drop the declaration and use Letter.
  it.each(sizes)('gives %s explicit page dimensions, not a paper name', size => {
    const { widthMm, heightMm } = printConfigs[size];
    expect(generatePrintCSS(size)).toContain(`size: ${widthMm}mm ${heightMm}mm;`);
  });

  it.each(sizes)('keeps a 120-year grid on %s no taller than a 90-year one', size => {
    const height = (years: number) => {
      const css = generatePrintCSS(size, years);
      return years * (pxOf(css, '--week-size') + pxOf(css, '--week-gap'));
    };
    expect(height(120)).toBeLessThanOrEqual(height(90) + 0.5);
  });

  it('does not enlarge squares for short spans', () => {
    expect(generatePrintCSS('A4', 40)).toBe(generatePrintCSS('A4', 90));
  });
});
