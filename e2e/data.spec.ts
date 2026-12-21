import { readFile } from 'node:fs/promises';
import { test, expect, seed, stored, ALEX, TODAY, Page } from './fixtures';

/** Seed once: seed() re-seeds on every load, which would hide whether data survives a reload. */
async function seedOnce(page: Page, data: unknown = ALEX) {
  await page.addInitScript(d => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem('yliw-user-data', JSON.stringify(d));
    sessionStorage.setItem('seeded', '1');
  }, data);
}

test('start over clears the calendar from storage, not just the screen', async ({ page }) => {
  await seedOnce(page);
  await page.goto('/calendar');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(page.getByLabel('Your name')).toHaveValue('');
  expect(await stored(page)).toBeNull();
  await page.reload();
  await expect(page.getByLabel('Your name')).toHaveValue('');
});

test.describe('editing your details', () => {
  test.beforeEach(async ({ page }) => {
    await seed(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Edit your details' }).click();
  });

  test('previews the same weeks lived as the calendar', async ({ page }) => {
    // The calendar fixture pins this date and shows 1,900 lived, 2,779 remaining.
    await page.clock.setFixedTime(TODAY);
    await page.reload();
    await page.getByRole('button', { name: 'Edit your details' }).click();
    await expect(page.getByText('You are here: 1,900 weeks lived, 2,779 to go.')).toBeVisible();
  });

  test('opens with the current details filled in', async ({ page }) => {
    await expect(page.getByLabel('Your name')).toHaveValue('Alex Rivera');
    await expect(page.getByLabel('Birth date')).toHaveValue('1990-03-12');
    await expect(page.getByLabel(/Life expectancy/)).toHaveValue('90');
  });

  test('saves changes and keeps every milestone', async ({ page }) => {
    await page.getByLabel('Your name').fill('Alex R.');
    await page.getByLabel(/Life expectancy/).fill('80');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { name: "Alex R.'s milestones" })).toBeVisible();
    const saved = JSON.parse((await stored(page))!);
    expect(saved).toMatchObject({ name: 'Alex R.', endAge: 80, birthDate: '1990-03-12' });
    expect(saved.events).toHaveLength(3);
  });

  test('warns before pushing milestones off the calendar, and cancelling changes nothing', async ({ page }) => {
    await page.getByLabel('Birth date').fill('2010-01-01');
    let asked = '';
    page.once('dialog', dialog => { asked = dialog.message(); dialog.dismiss(); });
    await page.getByRole('button', { name: 'Save changes' }).click();
    expect(asked).toMatch(/^1 milestone would fall/); // University starts in 2008
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
    expect(JSON.parse((await stored(page))!).birthDate).toBe('1990-03-12');
  });

  test('cancel goes back without saving', async ({ page }) => {
    await page.getByLabel('Your name').fill('Someone else');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { name: "Alex Rivera's milestones" })).toBeVisible();
  });
});

test('one unreadable milestone does not hide the calendar, and the original is kept', async ({ page }) => {
  const broken = structuredClone(ALEX);
  broken.events[2].startDate = 'nope';
  await seedOnce(page, broken);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: "Alex Rivera's milestones" })).toBeVisible();
  const notice = page.getByRole('alert').filter({ hasText: 'could not be read' });
  await expect(notice).toContainText('left out: Wedding');

  await page.reload(); // the notice outlives the save that followed the first load
  const [file] = await Promise.all([page.waitForEvent('download'), notice.getByRole('button', { name: 'Download it' }).click()]);
  expect(JSON.parse(await readFile((await file.path())!, 'utf8'))).toEqual(broken);

  page.once('dialog', dialog => dialog.accept());
  await notice.getByRole('button', { name: 'Discard it' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: "Alex Rivera's milestones" })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('says so when the browser refuses to save', async ({ page }) => {
  await seedOnce(page);
  await page.goto('/');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  page.once('dialog', dialog => dialog.accept());
  await page.getByTitle('Delete event').first().click();
  await expect(page.getByRole('alert').filter({ hasText: 'could not be saved' })).toBeVisible();
});

test.describe('importing JSON', () => {
  const other = JSON.stringify({ name: 'Sam', birthDate: '1985-01-01', endAge: 90, quote: '', events: [] });
  const pick = (page: Page) => page.locator('input[type="file"][accept*="json"]')
    .setInputFiles({ name: 'sam.json', mimeType: 'application/json', buffer: Buffer.from(other) });

  test('asks before replacing the calendar, and cancelling keeps it', async ({ calendar: page }) => {
    let asked = '';
    page.once('dialog', dialog => { asked = dialog.message(); dialog.dismiss(); });
    await pick(page);
    await expect.poll(() => asked).toContain("Replace your calendar with Sam's");
    expect(JSON.parse((await stored(page))!).name).toBe('Alex Rivera');
  });

  test('replaces it once confirmed', async ({ calendar: page }) => {
    page.once('dialog', dialog => dialog.accept());
    await pick(page);
    await expect(page.getByRole('heading', { name: "Sam's Life in Weeks" })).toBeVisible();
    expect(JSON.parse((await stored(page))!).name).toBe('Sam');
  });
});
