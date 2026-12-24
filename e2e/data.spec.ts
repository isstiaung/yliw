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

  test('warns before hiding a week note, which no milestone would have flagged', async ({ page }) => {
    await seed(page, { ...ALEX, events: [], notes: { '1990-05-14': 'First steps' } });
    await page.reload();
    await page.getByRole('button', { name: 'Edit your details' }).click();
    await page.getByLabel('Birth date').fill('1991-03-12');
    let asked = '';
    page.once('dialog', dialog => { asked = dialog.message(); dialog.dismiss(); });
    await page.getByRole('button', { name: 'Save changes' }).click();
    expect(asked).toMatch(/^1 week note would fall/);
    expect(JSON.parse((await stored(page))!).birthDate).toBe('1990-03-12');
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

test('a milestone added in one tab survives a change in another', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(d => localStorage.setItem('yliw-user-data', JSON.stringify(d)), ALEX);
  await page.reload();
  const other = await context.newPage();
  await other.goto('/');

  const add = async (tab: Page, title: string) => {
    await tab.getByRole('button', { name: 'Add milestone' }).click();
    await tab.getByRole('dialog').getByLabel('Title').fill(title);
    await tab.getByRole('dialog').getByLabel('Start date').fill('2020-01-01');
    await tab.getByRole('dialog').getByRole('button', { name: 'Add milestone' }).click();
  };
  await add(page, 'From the first tab');
  await expect(other.getByText('From the first tab')).toBeVisible();
  await add(other, 'From the second tab');
  await expect(page.getByText('From the second tab')).toBeVisible();
  expect(JSON.parse((await stored(page))!).events).toHaveLength(5);
});

test('a life longer than 90 years can be drawn, and too short a one is pointed out', async ({ page }) => {
  await page.clock.setFixedTime(TODAY);
  await page.goto('/');
  await page.getByLabel('Your name').fill('Sam');
  await page.getByLabel('Birth date').fill('1930-01-01');
  await expect(page.getByText('makes you 96')).toBeVisible();
  await page.getByLabel(/Life expectancy/).fill('110');
  await expect(page.getByText('makes you 96')).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue to milestones' }).click();
  await page.getByRole('button', { name: 'View life calendar' }).click();
  await expect(page.getByRole('row')).toHaveCount(110);
  await expect(page.locator('[role="gridcell"][aria-label*="this week"]')).toHaveCount(1);
});

test('this week moves on when the day changes while the app stays open', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-09-29T23:58:00') });
  await seedOnce(page);
  await page.goto('/calendar');
  await expect(page.locator('#week-1901')).toHaveAttribute('aria-label', /this week/);
  await page.clock.fastForward(7 * 24 * 60 * 60 * 1000);
  await expect(page.locator('#week-1902')).toHaveAttribute('aria-label', /this week/);
});

test('an ongoing milestone is drawn up to this week', async ({ page }) => {
  await page.clock.setFixedTime(TODAY);
  await seedOnce(page, { ...ALEX, events: [] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Add milestone' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Current job');
  await dialog.getByLabel('Start date').fill('2024-01-01');
  await dialog.getByLabel('Still going').check();
  await expect(dialog.getByLabel('End date')).toBeDisabled();
  await dialog.getByRole('button', { name: 'Add milestone' }).click();
  // By element, not role: a closed dialog loses its role a moment before it is
  // removed, and its preview shows the same dates.
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.getByText(/ – present$/)).toBeVisible();

  await page.clock.setFixedTime(new Date('2026-10-14T12:00:00')); // two weeks on
  await page.goto('/calendar');
  await expect(page.locator('#week-1903')).toHaveAttribute('aria-label', /this week, Current job/);
  await expect(page.locator('#week-1904')).not.toHaveAttribute('aria-label', /Current job/);
});

test('an icon name this version does not have is drawn as a star, and kept', async ({ page }) => {
  const events = [{ id: 'w', title: 'Wedding', startDate: '2019-06-17', endDate: '2019-06-23', color: '#a63d2f', icon: 'Heart' }];
  await seedOnce(page, { ...ALEX, events });
  await page.goto('/');
  const card = page.getByRole('heading', { name: 'Wedding' }).locator('..');
  await expect(card.locator('svg')).toHaveCount(1); // not an empty circle
  await page.goto('/calendar');
  await expect(page.locator('[aria-label*="Wedding"] svg').first()).toBeVisible();
  // Drawn differently, stored as it came: a version that knows the name still shows it.
  await page.locator('#week-900').click();
  await page.getByLabel('Note for this week').fill('Saved after');
  await page.getByRole('button', { name: 'Close' }).click();
  const saved = JSON.parse((await stored(page))!);
  expect(Object.values(saved.notes)).toEqual(['Saved after']);
  expect(saved.events[0].icon).toBe('Heart');
});

test('a deleted milestone can be brought back', async ({ page }) => {
  await seedOnce(page);
  await page.goto('/');
  await page.getByTitle('Delete event').first().click();
  await expect(page.getByText('Deleted “University”')).toBeVisible();
  expect(JSON.parse((await stored(page))!).events).toHaveLength(2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { name: 'University' })).toBeVisible();
  // First again, where it was: undo puts things back, it does not re-add them.
  expect(JSON.parse((await stored(page))!).events.map((e: { title: string }) => e.title)).toEqual([
    'University', 'Built the company', 'Wedding',
  ]);
});

test('suggests a backup after a few milestones, and stops once there is one', async ({ page }) => {
  await seedOnce(page);
  await page.goto('/');
  const reminder = page.getByText("3 milestones aren't backed up.");
  await expect(reminder).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  expect(JSON.parse(await readFile((await file.path())!, 'utf8')).events).toHaveLength(3);
  await expect(reminder).toHaveCount(0);
  await page.goto('/calendar');
  await expect(page.getByText(/Last backup: /)).toBeVisible();
});
