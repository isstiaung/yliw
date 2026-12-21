import { readFile } from 'node:fs/promises';
import { test, expect, stored } from './fixtures';

test('hides a category from the grid and the poster, but not from the data', async ({ calendar: page }) => {
  await page.getByLabel(/^Education/).uncheck();
  await expect(page.locator('#week-1000')).not.toHaveAttribute('aria-label', /University/);
  await expect(page.locator('.legend')).not.toContainText('University');
  const [svg] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download SVG' }).click()]);
  expect(await readFile((await svg.path())!, 'utf8')).not.toContain('University');
  const [ics] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download ICS' }).click()]);
  expect(await readFile((await ics.path())!, 'utf8')).toContain('University');
  expect(JSON.parse((await stored(page))!).events).toHaveLength(3);
});

test('colours by category with one legend entry each, and edits keep the real colour', async ({ calendar: page }) => {
  await page.getByLabel('Colour by category').check();
  await expect(page.locator('.legend')).toContainText('Education');
  await expect(page.locator('.legend')).not.toContainText('University');

  await page.locator('#week-1000').click();
  await page.getByRole('button', { name: 'Edit University' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Category').selectOption('Other');
  await dialog.getByRole('button', { name: 'Save milestone' }).click();
  await expect(page.locator('.legend')).toContainText('Other');
  const [university] = JSON.parse((await stored(page))!).events;
  expect(university).toMatchObject({ category: 'Other', color: '#33718f' });
});
