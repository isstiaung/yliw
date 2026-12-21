import { devices } from '@playwright/test';
import { test, expect, seed, stored, ALEX, TODAY } from './fixtures';

test('clicking a square selects that week, not the current one', async ({ calendar: page }) => {
  await page.locator('#week-900').click();
  await expect(page.getByRole('grid')).toHaveAttribute('aria-activedescendant', 'week-900');
  await expect(page.getByRole('tooltip')).toContainText('Week 900');
  await expect(page.getByRole('group', { name: 'Selected week' })).toContainText('Week 900 · age 17');
});

test('adds a milestone on the week that was clicked', async ({ calendar: page }) => {
  await page.locator('#week-1873').click();
  await page.getByRole('button', { name: 'Add milestone here' }).click();
  const dialog = page.getByRole('dialog', { name: 'New milestone' });
  await expect(dialog.getByLabel('Start date')).toHaveValue('2026-03-12');
  await expect(dialog.getByLabel('End date')).toHaveValue('2026-03-12');
  await dialog.getByLabel('Title').fill('Birthday trip');
  await dialog.getByRole('button', { name: 'Add milestone' }).click();
  await expect(page.locator('#week-1873')).toHaveAttribute('aria-label', /Birthday trip/);
  await expect(page.getByRole('button', { name: 'Edit Birthday trip' })).toBeVisible();
  expect(JSON.parse((await stored(page))!).events).toHaveLength(4);
});

test('edits a milestone from its square', async ({ calendar: page }) => {
  await page.locator('#week-1522').click();
  await page.getByRole('button', { name: 'Edit Wedding' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit milestone' }).getByLabel('Title')).toHaveValue('Wedding');
});

test('works from the keyboard, and Escape goes back to the grid', async ({ calendar: page }) => {
  const grid = page.getByRole('grid');
  const bar = page.getByRole('group', { name: 'Selected week' });
  await grid.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(bar).toBeFocused();
  await expect(bar).toContainText('Week 1,902');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); // Previous week
  await expect(bar).toContainText('Week 1,901');
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(grid).toBeFocused();
});

test('shows the whole tooltip on the top row and at both edges', async ({ calendar: page }) => {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const week of [1, 52]) {
      await page.locator(`#week-${week}`).hover();
      await expect(page.getByRole('tooltip')).toContainText(`Week ${week}`);
      const seen = await page.getByRole('tooltip').evaluate(tip => {
        const box = tip.getBoundingClientRect();
        // Clipping by an ancestor does not change the box, so look for one.
        let clipped = false;
        for (let el = tip.parentElement; el && el !== document.body; el = el.parentElement) {
          const { overflowX, overflowY } = getComputedStyle(el);
          if (overflowX !== 'visible' || overflowY !== 'visible') clipped = true;
        }
        return { clipped, onScreen: box.top >= 0 && box.left >= 0 && box.right <= document.documentElement.clientWidth };
      });
      expect(seen).toEqual({ clipped: false, onScreen: true });
    }
  }
});

test.describe('on a phone', () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test('tapping looks up a week, and the arrows correct a near miss', async ({ calendar: page }) => {
    await page.locator('#week-900').tap();
    const bar = page.getByRole('group', { name: 'Selected week' });
    await expect(bar).toContainText('Week 900');
    await bar.getByRole('button', { name: 'Next week' }).tap();
    await expect(bar).toContainText('Week 901');
  });
});

test('a shared calendar can be looked up but not edited', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.setFixedTime(TODAY);
  await seed(page, ALEX);
  await page.goto('/calendar');
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = await page.getByLabel('Share link').inputValue();
  await page.goto(link);
  await page.locator('#week-1522').click();
  const bar = page.getByRole('group', { name: 'Selected week' });
  await expect(bar).toContainText('Wedding');
  await expect(bar.getByRole('button', { name: /Add|Edit/ })).toHaveCount(0);
});
