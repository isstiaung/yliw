import { readFile } from 'node:fs/promises';
import { test, expect, seed, ALEX, TODAY, Page } from './fixtures';

/** Width and height of a PNG, and the first colour of its palette, which is the paper. */
const readPng = (bytes: Buffer) => ({
  width: bytes.readUInt32BE(16),
  height: bytes.readUInt32BE(20),
  paper: `#${bytes.subarray(41, 44).toString('hex')}`,
});

/** The box the chart occupies in the preview: every pixel that is not the paper. */
const chartBox = (page: Page) =>
  page.getByRole('img', { name: /Preview of the wallpaper/ }).evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(img, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
    const paper = data.slice(0, 3).join();
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (`${data[i]},${data[i + 1]},${data[i + 2]}` === paper) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
    return { width, height, left, top, right: width - 1 - right, bottom: height - 1 - bottom };
  });

/** Every request the page makes to the server's one piece of code. */
function watchServer(page: Page) {
  const seen: Array<{ method: string; path: string; body: Buffer | null }> = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/w/')) seen.push({ method: request.method(), path: pathname, body: request.postDataBuffer() });
  });
  return seen;
}

const address = (page: Page) => page.getByLabel('Address for this screen').inputValue();

async function open(page: Page, screen = 'iphone') {
  await page.clock.setFixedTime(TODAY);
  await seed(page);
  await page.goto('/wallpaper');
  await page.getByLabel('Screen', { exact: true }).selectOption(screen);
  await expect(page.getByRole('img', { name: /Preview of the wallpaper/ })).toBeVisible();
}

async function createAddress(page: Page) {
  const sent = page.waitForResponse(response => response.request().method() === 'PUT' && new URL(response.url()).pathname.startsWith('/w/'));
  await page.getByRole('button', { name: 'Create my wallpaper address' }).click();
  expect((await sent).status()).toBe(204);
  await expect(page.getByRole('status').filter({ hasText: 'Up to date' })).toBeVisible();
  return address(page);
}

test.describe('making a wallpaper', () => {
  test('is reached from the calendar, and sends nothing anywhere', async ({ page }) => {
    const server = watchServer(page);
    await page.clock.setFixedTime(TODAY);
    await seed(page);
    await page.goto('/calendar');
    await page.getByRole('link', { name: 'Make a wallpaper' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your life in weeks, on your screen');

    await page.getByLabel('Screen', { exact: true }).selectOption('iphone');
    await page.getByRole('radio', { name: 'Bottom right' }).check();
    await page.getByLabel(/^Size/).fill('60');

    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download wallpaper' }).click()]);
    expect(file.suggestedFilename()).toBe('life-in-weeks-1179x2556.png');
    expect(readPng(await readFile((await file.path())!))).toEqual({ width: 1179, height: 2556, paper: '#f7f0e1' });

    await page.waitForTimeout(2000); // longer than the wait before an upload would start
    expect(server).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('yliw-wallpaper'))).toBeNull();
  });

  test('centres the chart, and moves and resizes it as asked', async ({ page }) => {
    await open(page);
    const centred = await chartBox(page);
    expect([centred.width, centred.height]).toEqual([1179, 2556]);
    expect(Math.abs(centred.left - centred.right)).toBeLessThanOrEqual(1);
    // Under the clock: the top 30% of a lock screen is left clear, and the bottom 12%.
    expect(centred.top).toBeGreaterThanOrEqual(Math.round(2556 * 0.3));
    expect(centred.bottom).toBeGreaterThanOrEqual(Math.round(2556 * 0.12));
    const full = centred.height - centred.top - centred.bottom;

    await page.getByLabel(/^Size/).fill('60');
    await page.getByRole('radio', { name: 'Top left' }).check();
    const corner = await chartBox(page);
    expect([corner.left, corner.top]).toEqual([Math.round(1179 * 0.07), Math.round(2556 * 0.3)]);
    expect(corner.height - corner.top - corner.bottom).toBeLessThan(full * 0.7);

    await page.getByRole('radio', { name: 'Bottom right' }).check();
    const opposite = await chartBox(page);
    expect([opposite.right, opposite.bottom]).toEqual([Math.round(1179 * 0.07), Math.round(2556 * 0.12)]);
  });

  test('turns the chart on its side for a wide screen, and leaves a desktop less room to clear', async ({ page }) => {
    await open(page, 'macbook-pro');
    await expect(page.getByRole('radio', { name: /menu bar and Dock/ })).toBeChecked();
    await expect(page.getByLabel(/^Size/)).toHaveValue('70');
    const box = await chartBox(page);
    expect([box.width, box.height]).toEqual([3024, 1964]);
    expect(Math.abs(box.left - box.right)).toBeLessThanOrEqual(1);
    // 90 years across, 52 weeks down.
    expect((box.width - box.left - box.right) / (box.height - box.top - box.bottom)).toBeGreaterThan(1.5);

    // The same screen as a lock screen keeps the top clear.
    await page.getByRole('radio', { name: /lock screen/ }).check();
    expect((await chartBox(page)).top).toBeGreaterThanOrEqual(Math.round(1964 * 0.3));
  });

  test('takes any size a screen can be, and says why when it cannot', async ({ page }) => {
    await open(page, 'custom');
    await page.getByLabel('Width in pixels').fill('2880');
    await page.getByLabel('Height in pixels').fill('5120');
    expect(await chartBox(page)).toMatchObject({ width: 2880, height: 5120 });

    await page.getByLabel('Width in pixels').fill('100');
    await expect(page.getByText('The smallest picture is 320 pixels a side.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download wallpaper' })).toBeDisabled();

    await page.getByLabel('Width in pixels').fill('99999');
    await expect(page.getByText('The largest picture is 5120 by 2880 pixels.')).toBeVisible();
  });

  test('remembers the screen and the chart between visits', async ({ page }) => {
    await open(page);
    await page.getByRole('radio', { name: 'Bottom', exact: true }).check();
    await page.getByLabel(/^Size/).fill('75');
    await page.goto('/calendar');
    await page.goto('/wallpaper');
    await expect(page.getByLabel('Screen', { exact: true })).toHaveValue('iphone');
    await expect(page.getByRole('radio', { name: 'Bottom', exact: true })).toBeChecked();
    await expect(page.getByLabel(/^Size/)).toHaveValue('75');
  });

  test('needs a calendar', async ({ page }) => {
    await page.goto('/wallpaper');
    await expect(page.getByRole('heading', { name: /Your Life In Weeks|life in weeks/i }).first()).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });
});

test.describe('a live wallpaper', () => {
  test('stores an encrypted copy, and the address draws it at the size asked for', async ({ page, request }) => {
    await open(page);
    const server = watchServer(page);
    const link = await createAddress(page);
    expect(link).toMatch(/\/w\/[\w-]{32}\.png\?size=1179x2556&for=lock&at=center&zoom=100&tz=[\w/+-]+$/);

    // What left the browser: one upload, with nothing in it that can be read.
    expect(server.map(r => r.method)).toEqual(['PUT']);
    const sent = server[0].body!.toString('latin1');
    for (const clear of ['Alex', 'Rivera', 'University', 'Wedding', 'Memento', '1990-03-12', '2019-06-17', '#33718f']) expect(sent).not.toContain(clear);
    // Filed under a hash of the secret, never the secret.
    expect(server[0].path).not.toContain(new URL(link).pathname.slice(3, 35));

    const picture = await request.get(link);
    expect(picture.status()).toBe(200);
    expect(picture.headers()['content-type']).toBe('image/png');
    expect(picture.headers()['cache-control']).toBe('no-store');
    expect(readPng(await picture.body())).toEqual({ width: 1179, height: 2556, paper: '#f7f0e1' });
  });

  test('gives each screen and each chart position its own address, for the same wallpaper', async ({ page, request }) => {
    await open(page);
    const phone = await createAddress(page);
    await page.getByLabel('Screen', { exact: true }).selectOption('macbook-pro');
    await page.getByRole('radio', { name: 'Right', exact: true }).check();
    const mac = await address(page);
    expect(mac).toContain('size=3024x1964&for=desktop&at=right&zoom=70');
    expect(new URL(mac).pathname).toBe(new URL(phone).pathname);
    expect(readPng(await (await request.get(mac)).body())).toMatchObject({ width: 3024, height: 1964 });
  });

  test('follows the calendar: a change is sent by itself', async ({ page, request }) => {
    await open(page);
    const link = await createAddress(page);

    await page.goto('/calendar');
    const sent = page.waitForResponse(response => response.request().method() === 'PUT');
    await page.getByRole('button', { name: /Dark/ }).click();
    expect((await sent).status()).toBe(204);
    expect(readPng(await (await request.get(link)).body()).paper).toBe('#16120e');
  });

  test('sends nothing more while nothing changes', async ({ page }) => {
    await open(page);
    await createAddress(page);
    const server = watchServer(page);
    await page.goto('/calendar');
    await page.goto('/wallpaper');
    await page.getByRole('radio', { name: 'Top', exact: true }).check();
    await page.waitForTimeout(2500);
    expect(server).toEqual([]);
  });

  test('is deleted from the server on Delete', async ({ page, request }) => {
    await open(page);
    const link = await createAddress(page);
    page.once('dialog', dialog => dialog.accept());
    const removed = page.waitForResponse(response => response.request().method() === 'DELETE');
    await page.getByRole('button', { name: 'Delete' }).click();
    expect((await removed).status()).toBe(204);

    expect((await request.get(link)).status()).toBe(404);
    await expect(page.getByRole('button', { name: 'Create my wallpaper address' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('yliw-wallpaper'))).toBeNull();
  });

  test('can be given a new address, which ends the old one', async ({ page, request }) => {
    await open(page);
    const old = await createAddress(page);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'New address' }).click();
    await expect.poll(() => address(page)).not.toBe(old);
    await expect(page.getByRole('status').filter({ hasText: 'Up to date' })).toBeVisible();
    const next = await address(page);
    await expect.poll(async () => (await request.get(old)).status()).toBe(404);
    expect((await request.get(next)).status()).toBe(200);
  });

  test('is deleted from the server by Start over', async ({ page, request }) => {
    await open(page);
    const link = await createAddress(page);
    await page.goto('/calendar');
    page.once('dialog', dialog => dialog.accept());
    const removed = page.waitForResponse(response => response.request().method() === 'DELETE');
    await page.getByRole('button', { name: 'Start over' }).click();
    expect((await removed).status()).toBe(204);
    expect((await request.get(link)).status()).toBe(404);
  });

  test('says when the server cannot be reached, and sends once it can', async ({ page, request }) => {
    await open(page);
    await page.route('**/w/**', route => route.abort());
    await page.getByRole('button', { name: 'Create my wallpaper address' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'could not be reached' })).toBeVisible();
    const link = await address(page);
    expect((await request.get(link)).status()).toBe(404);

    await page.unroute('**/w/**');
    const sent = page.waitForResponse(response => response.request().method() === 'PUT');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    expect((await sent).status()).toBe(204);
    await expect(page.getByRole('status').filter({ hasText: 'Up to date' })).toBeVisible();
    expect((await request.get(link)).status()).toBe(200);
  });

  test('travels in the backup file to a new browser, which can then change it', async ({ page, browser, request }) => {
    await open(page);
    const link = await createAddress(page);
    await page.goto('/calendar');
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export JSON' }).click()]);
    const backup = await readFile((await file.path())!);
    expect(JSON.parse(backup.toString()).wallpaper.secret).toBe(new URL(link).pathname.slice(3, 35));

    // A browser that has never seen this calendar.
    const fresh = await browser.newContext();
    const other = await fresh.newPage();
    await other.goto('/');
    const sent = other.waitForResponse(response => response.request().method() === 'PUT');
    let asked = '';
    other.once('dialog', dialog => { asked = dialog.message(); dialog.accept(); });
    await other.locator('input[type="file"][accept*="json"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup });
    expect(asked).toContain('live wallpaper address');
    await expect(other.getByRole('heading', { name: "Alex Rivera's milestones" })).toBeVisible();
    // It holds the edit key, so the server takes its copy.
    expect((await sent).status()).toBe(204);
    await other.goto('/wallpaper');
    await other.getByLabel('Screen', { exact: true }).selectOption('iphone');
    expect(new URL(await address(other)).pathname).toBe(new URL(link).pathname);
    expect((await request.get(link)).status()).toBe(200);
    await fresh.close();
  });

  test('is not taken from a backup file without a yes, so a file from someone else uploads nothing', async ({ page, browser }) => {
    await open(page);
    await createAddress(page);
    await page.goto('/calendar');
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export JSON' }).click()]);
    const backup = await readFile((await file.path())!);

    const fresh = await browser.newContext();
    const other = await fresh.newPage();
    const server = watchServer(other);
    await other.goto('/');
    other.once('dialog', dialog => dialog.dismiss());
    await other.locator('input[type="file"][accept*="json"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup });
    await expect(other.getByRole('heading', { name: "Alex Rivera's milestones" })).toBeVisible();
    await other.waitForTimeout(2500);
    expect(server).toEqual([]);
    expect(await other.evaluate(() => localStorage.getItem('yliw-wallpaper'))).toBeNull();
    await fresh.close();
  });

  test('leaves nothing on the server when Start over overtakes an upload', async ({ page, request }) => {
    await open(page);
    const link = await createAddress(page);
    await page.goto('/calendar');

    // The upload of a theme change is held up, and reaches the server after the delete.
    let release!: () => void;
    const held = new Promise<void>(resolve => (release = resolve));
    await page.route('**/w/**', async route => {
      if (route.request().method() === 'PUT') await held;
      await route.continue();
    });
    const uploading = page.waitForRequest(r => r.method() === 'PUT');
    await page.getByRole('button', { name: /Dark/ }).click();
    await uploading;
    page.once('dialog', dialog => dialog.accept());
    const removed = page.waitForResponse(response => response.request().method() === 'DELETE');
    await page.getByRole('button', { name: 'Start over' }).click();
    expect((await removed).status()).toBe(204);
    expect((await request.get(link)).status()).toBe(404);

    const again = page.waitForResponse(response => response.request().method() === 'DELETE');
    release();
    expect((await again).status()).toBe(204);
    expect((await request.get(link)).status()).toBe(404);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('yliw-wallpaper'))).toBeNull();
  });

  test('is sent once when two tabs are open, and both tabs take the new theme', async ({ page, context, request }) => {
    await open(page);
    const link = await createAddress(page);
    const second = await context.newPage();
    await second.clock.setFixedTime(TODAY);
    await second.goto('/wallpaper');
    await expect(second.getByRole('status').filter({ hasText: 'Up to date' })).toBeVisible();
    await page.goto('/calendar');

    const uploads: string[] = [];
    context.on('request', r => {
      if (r.method() === 'PUT') uploads.push(new URL(r.url()).pathname);
    });
    await page.getByRole('button', { name: /Dark/ }).click();
    await expect.poll(async () => readPng(await (await request.get(link)).body()).paper).toBe('#16120e');
    await expect(second.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(second.getByRole('status').filter({ hasText: 'Up to date' })).toBeVisible();

    // Long enough for the tabs to have corrected each other several times over, if they were going to.
    await page.waitForTimeout(6000);
    expect(uploads.length).toBeGreaterThanOrEqual(1);
    expect(uploads.length).toBeLessThanOrEqual(2);
    expect(readPng(await (await request.get(link)).body()).paper).toBe('#16120e');
  });

  test('is shared by every tab of the browser', async ({ page, context }) => {
    await open(page);
    const second = await context.newPage();
    await second.clock.setFixedTime(TODAY);
    await second.goto('/wallpaper');
    await second.getByLabel('Screen', { exact: true }).selectOption('iphone');
    await expect(second.getByRole('button', { name: 'Create my wallpaper address' })).toBeVisible();

    const link = await createAddress(page);
    await expect(second.getByLabel('Address for this screen')).toHaveValue(link);
    await expect(second.getByRole('status').filter({ hasText: 'Up to date' })).toBeVisible();
  });
});

test('a calendar with no wallpaper address never contacts the server', async ({ page }) => {
  const server = watchServer(page);
  await page.clock.setFixedTime(TODAY);
  await seed(page, { ...ALEX, events: [] });
  await page.goto('/');
  await page.goto('/calendar');
  await page.getByRole('button', { name: /Dark/ }).click();
  await page.waitForTimeout(2500);
  expect(server).toEqual([]);
});
