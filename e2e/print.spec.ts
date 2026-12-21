import { test, expect } from './fixtures';

/** Portrait sizes in PDF points. */
const PAPER = {
  A5: [420, 595], A4: [595, 842], A3: [842, 1191], A2: [1191, 1684], A1: [1684, 2384], A0: [2384, 3370],
} as const;

for (const [paper, [width, height]] of Object.entries(PAPER)) {
  test(`${paper} prints the whole poster on one sheet of ${paper}`, async ({ calendar: page }) => {
    await page.getByRole('button', { name: new RegExp(`^${paper}`) }).click();
    const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1');

    const boxes = [...pdf.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/g)];
    expect(boxes).toHaveLength(1); // one page
    expect(Math.abs(Number(boxes[0][1]) - width)).toBeLessThan(2);
    expect(Math.abs(Number(boxes[0][2]) - height)).toBeLessThan(2);

    // The PDF would silently crop a grid wider than the sheet.
    await page.setViewportSize({ width: Math.floor(((width / 72) - 0.8) * 96), height: 1000 });
    await page.emulateMedia({ media: 'print' });
    const overflow = await page.evaluate(() => {
      const grid = document.querySelector('[role="grid"]')!.getBoundingClientRect();
      return grid.left < 0 || grid.right > document.documentElement.clientWidth;
    });
    expect(overflow).toBe(false);
  });
}
