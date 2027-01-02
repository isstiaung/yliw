import { test, expect, seed, ALEX } from './fixtures';

test('links a valid manifest whose icons all load', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const manifest = await (await request.get(href!)).json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  for (const icon of manifest.icons) {
    expect((await request.get(icon.src)).status()).toBe(200);
  }
});

test('keeps every font the stylesheet names, not only the ones the first page used', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
  });
  const fonts = await page.evaluate(async () => {
    const cached = new Set<string>();
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) cached.add(new URL(request.url).pathname);
    }
    const wanted = new Set<string>();
    for (const sheet of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
      const css = await (await fetch(sheet.href)).text();
      for (const [, reference] of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
        const path = new URL(reference, sheet.href).pathname;
        if (path.endsWith('.woff2')) wanted.add(path);
      }
    }
    return { wanted: wanted.size, missing: [...wanted].filter(path => !cached.has(path)) };
  });
  expect(fonts.wanted).toBeGreaterThan(5); // more than the preloaded Latin files
  expect(fonts.missing).toEqual([]);
});

test('works offline after a single visit', async ({ page, context }) => {
  await seed(page);
  await page.goto('/calendar');
  await expect(page.getByRole('gridcell').first()).toBeAttached();
  // Wait until the worker has installed, precached, and taken control.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${ALEX.name}'s Life in Weeks`);
  await expect(page.getByRole('gridcell')).toHaveCount(4680);

  // A page never visited before also opens, from the precached shell.
  await page.goto('/view#s=x');
  await expect(page.getByRole('heading', { name: "Can't open this link" })).toBeVisible();

  // So does the wallpaper page, which draws its picture without a server.
  await page.goto('/wallpaper');
  await expect(page.getByRole('img', { name: /Preview of the wallpaper/ })).toBeVisible();
});

test('never keeps a live wallpaper in the offline cache', async ({ page }) => {
  await seed(page);
  await page.goto('/wallpaper');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    }
  });
  await page.getByLabel('Screen', { exact: true }).selectOption('iphone');
  await page.getByRole('button', { name: 'Create my wallpaper address' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Up to date' })).toBeVisible();
  const address = await page.getByLabel('Address for this screen').inputValue();

  const cached = await page.evaluate(async url => {
    const response = await fetch(url);
    const paths: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) paths.push(new URL(request.url).pathname);
    }
    return { status: response.status, wallpapers: paths.filter(path => path.startsWith('/w/')), pages: paths.length };
  }, address);
  expect(cached.status).toBe(200);
  expect(cached.pages).toBeGreaterThan(5);
  expect(cached.wallpapers).toEqual([]);
});
