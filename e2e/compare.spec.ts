import { test, expect, stored, ALEX, Page } from './fixtures';

const SAM = {
  name: 'Sam Lee', birthDate: '1992-03-12', endAge: 90, quote: '',
  events: [{ id: 's', title: 'Moved to Lisbon', startDate: '2020-03-12', endDate: '2020-03-12', color: '#3f7d6a', icon: 'Home' }],
};

/** Sam's own share link, made on Sam's calendar. */
async function samsLink(page: Page, passphrase?: string) {
  await page.evaluate(d => localStorage.setItem('yliw-user-data', JSON.stringify(d)), SAM);
  await page.goto('/');
  await page.getByRole('button', { name: 'View life calendar' }).click();
  if (passphrase) {
    await page.getByLabel('Protect with a passphrase').check();
    await page.getByLabel('Passphrase', { exact: true }).fill(passphrase);
  }
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = await page.getByLabel('Share link', { exact: true }).inputValue();
  await page.evaluate(d => localStorage.setItem('yliw-user-data', JSON.stringify(d)), ALEX);
  return link;
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-30T12:00:00'));
  await page.goto('/');
});

test('lays another life over this one by date or by age, and stores nothing', async ({ page }) => {
  const link = await samsLink(page);
  await page.goto('/calendar');
  // Opening the calendar rewrites its dates as plain days. Wait for that, or
  // `before` may be the copy from just before it.
  await expect.poll(() => stored(page)).toContain('"birthDate":"1990-03-12"');
  const before = await stored(page);
  await page.getByLabel('Link to compare').fill(link);
  await page.getByRole('button', { name: 'Compare', exact: true }).click();

  // Alex turns 30 on the day Sam turns 28.
  const at = (age: number) => page.locator(`#week-${age * 52 + 1}`);
  await expect(at(30)).toHaveAttribute('aria-label', /Sam: Moved to Lisbon/);
  await expect(page.getByText(/alive together for 1,796 weeks/)).toBeVisible();
  await page.getByLabel('The same age').check();
  await expect(at(28)).toHaveAttribute('aria-label', /Sam: Moved to Lisbon/);
  await expect(at(30)).not.toHaveAttribute('aria-label', /Sam/);

  await page.getByRole('button', { name: 'Stop comparing' }).click();
  await expect(at(28)).not.toHaveAttribute('aria-label', /Sam/);
  expect(await stored(page)).toBe(before);
});

test('asks for the passphrase of a protected link', async ({ page }) => {
  const link = await samsLink(page, 'correct horse');
  await page.goto('/calendar');
  await page.getByLabel('Link to compare').fill(link);
  await page.getByLabel('Passphrase for their link').fill('wrong one!');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.getByText('Wrong passphrase')).toBeVisible();
  await page.getByLabel('Passphrase for their link').fill('correct horse');
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop comparing' })).toBeVisible();
});

test('can start from the shared calendar, on a phone too', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  const link = await samsLink(page);
  await page.goto('about:blank');
  await page.goto(link);
  await page.getByRole('button', { name: 'Compare with mine' }).click();
  await expect(page.getByRole('heading', { name: "Alex Rivera's Life in Weeks" })).toBeVisible();
  await expect(page.locator('.legend')).toContainText('Sam: Moved to Lisbon');
});
