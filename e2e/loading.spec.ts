import { test, expect, seed, ALEX } from './fixtures';

test.use({ serviceWorkers: 'block' });

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`offers a reload when a script never arrives (motion: ${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await seed(page);
    const chunks = '**/_next/static/chunks/*.js';
    await page.route(chunks, route => route.abort());
    await page.goto('/calendar#kept');

    const reload = page.getByRole('button', { name: 'Reload' });
    await expect(page.getByText('Preparing your calendar…')).toBeVisible();
    await expect(reload).toBeHidden();
    await expect(reload).toBeVisible({ timeout: 12_000 });

    await page.unroute(chunks);
    await reload.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${ALEX.name}'s Life in Weeks`);
    // Share links keep the calendar after the #, so a reload must not drop it.
    expect(new URL(page.url()).hash).toBe('#kept');
  });
}
