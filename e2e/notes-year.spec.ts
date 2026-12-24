import { test, expect, stored, ALEX } from './fixtures';

test('a note is saved on its week, and shown again there', async ({ calendar: page }) => {
  await page.locator('#week-900').click();
  await page.getByLabel('Note for this week').fill('Learned to swim');
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByLabel('Note for this week')).toHaveValue('');
  await expect(page.locator('#week-900')).toHaveAttribute('aria-label', /has a note/);
  expect(Object.values(JSON.parse((await stored(page))!).notes)).toEqual(['Learned to swim']);
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByLabel('Note for this week')).toHaveValue('Learned to swim');
});

test('a note still being typed survives a reload, and closing the tab', async ({ page, context }) => {
  // Stored once, not seeded on every load: the reload has to find what was saved.
  await page.goto('/');
  await page.evaluate(data => localStorage.setItem('yliw-user-data', JSON.stringify(data)), ALEX);
  await page.goto('/calendar');
  const type = async (week: number, text: string) => {
    await page.locator(`#week-${week}`).click();
    await page.getByLabel('Note for this week').click();
    await page.keyboard.type(text);
  };
  // No click elsewhere first: the box never loses focus.
  await type(900, 'Typed, then reloaded');
  await page.reload();
  expect(Object.values(JSON.parse((await stored(page))!).notes)).toEqual(['Typed, then reloaded']);

  await type(901, 'Typed, then closed');
  await page.close({ runBeforeUnload: true });
  const reopened = await context.newPage();
  await reopened.goto('/calendar');
  expect(Object.values(JSON.parse((await stored(reopened))!).notes)).toEqual(['Typed, then reloaded', 'Typed, then closed']);
});

test('an open note box follows a change made in another tab', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(data => localStorage.setItem('yliw-user-data', JSON.stringify(data)), ALEX);
  await page.goto('/calendar');
  await page.locator('#week-900').click();
  const box = page.getByLabel('Note for this week');
  await box.fill('From the first tab');
  await page.locator('h1').click();
  await page.locator('#week-900').click();

  const other = await context.newPage();
  await other.goto('/calendar');
  await other.locator('#week-900').click();
  await other.getByLabel('Note for this week').fill('Rewritten in the second');
  await other.locator('h1').click();

  // The old text left in the box would be saved over the newer note on leaving it.
  await expect(box).toHaveValue('Rewritten in the second');
  await page.locator('h1').click();
  expect(Object.values(JSON.parse((await stored(page))!).notes)).toEqual(['Rewritten in the second']);
});

test('Escape while typing keeps the note', async ({ calendar: page }) => {
  await page.locator('#week-900').click();
  await page.getByLabel('Note for this week').fill('Half a thought');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: 'Selected week' })).toHaveCount(0);
  expect(Object.values(JSON.parse((await stored(page))!).notes)).toEqual(['Half a thought']);
});

test('notes stay out of a share link unless included', async ({ calendar: page }) => {
  await page.locator('#week-900').click();
  await page.getByLabel('Note for this week').fill('Private');
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  const bare = await page.getByLabel('Share link').inputValue();
  await page.getByLabel(/Include my week notes/).check();
  await page.getByRole('button', { name: 'Create link' }).click();
  await expect(page.getByLabel('Share link')).not.toHaveValue(bare);
  const full = await page.getByLabel('Share link').inputValue();

  await page.goto(full);
  await expect(page.locator('#week-900')).toHaveAttribute('aria-label', /has a note/);
  await page.goto(bare);
  await expect(page.locator('#week-900')).not.toHaveAttribute('aria-label', /has a note/);
});

test('the year view shows 52 weeks big enough to tap, and moves by year', async ({ calendar: page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.locator('#week-1522').click();
  const bar = page.getByRole('group', { name: 'Selected week' });
  await bar.getByRole('button', { name: 'Year', exact: true }).click();
  const weeks = bar.getByRole('group', { name: 'Weeks of this year' }).getByRole('button');
  await expect(weeks).toHaveCount(52);
  const box = (await weeks.first().boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThan(18);
  await weeks.nth(0).click();
  await expect(bar).toContainText('Week 1,509');
  await bar.getByRole('button', { name: 'Next year' }).click();
  await expect(bar).toContainText('Week 1,561');
});
