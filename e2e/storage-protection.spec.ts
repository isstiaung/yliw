import { test, expect, seed, ALEX, TODAY } from './fixtures';

test('asks the browser to keep the data once there is something to keep', async ({ page }) => {
  await page.addInitScript(() => {
    let kept = false;
    Object.assign(window, { persistCalls: 0 });
    navigator.storage.persisted = async () => kept;
    navigator.storage.persist = async () => {
      (window as unknown as { persistCalls: number }).persistCalls++;
      return (kept = true);
    };
  });
  await page.clock.setFixedTime(TODAY);
  await seed(page, { ...ALEX, events: [] });
  await page.goto('/');
  const calls = () => page.evaluate(() => (window as unknown as { persistCalls: number }).persistCalls);
  await page.getByRole('button', { name: 'Add milestone' }).click();
  expect(await calls()).toBe(0);
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Moved');
  await dialog.getByLabel('Start date').fill('2020-01-01');
  await dialog.getByRole('button', { name: 'Add milestone' }).click();
  await expect.poll(calls).toBe(1);
  await page.getByRole('button', { name: 'View life calendar' }).click();
  await expect(page.getByText('This browser will keep your calendar')).toBeVisible();
  expect(await calls()).toBe(1);
});

test('offers to install when the browser can', async ({ calendar: page }) => {
  await expect(page.getByRole('button', { name: 'Install as an app' })).toHaveCount(0);
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt'), {
      prompt: async () => document.body.setAttribute('data-prompted', ''),
    });
    window.dispatchEvent(event);
  });
  await page.getByRole('button', { name: 'Install as an app' }).click();
  await expect(page.locator('body[data-prompted]')).toBeAttached();
  await expect(page.getByRole('button', { name: 'Install as an app' })).toHaveCount(0);
});
