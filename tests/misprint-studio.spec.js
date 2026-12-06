const { test, expect, devices } = require('@playwright/test');

const route = '/misprint-studio/';
const readout = page => page.getByLabel('Plate offset');

async function mark(page) {
  const circle = page.locator('#crosshair circle').last();
  await circle.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await circle.boundingBox();
  return { x: x + width / 2, y: y + height / 2, scale: width / 34 };
}

test('the blue plate follows a mouse drag and stops on release', async ({ page }) => {
  await page.goto(route);
  await expect(page.getByRole('heading', { name: 'MISPRINT STUDIO.' })).toBeVisible();
  await expect(readout(page)).toHaveText('X +28 Y −08');
  const start = await mark(page);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x - 40 * start.scale, start.y + 24 * start.scale, { steps: 5 });
  await page.mouse.up();
  await expect(readout(page)).toHaveText(/^X −(?:10|11|12|13|14|15) Y \+1[3-9]$/);
  const offsetAfterDrag = await readout(page).textContent();
  const end = await mark(page);
  expect(Math.abs((start.x - end.x) / start.scale - 40)).toBeLessThan(3.5);
  await page.mouse.move(start.x, start.y);
  await expect(readout(page)).toHaveText(offsetAfterDrag);
});

test('keyboard controls nudge the print, announce the offset, and reset it', async ({ page }) => {
  await page.goto(route);
  const left = page.getByRole('button', { name: 'Move plate left' });
  await left.focus();
  await page.keyboard.press('Enter');
  await expect(readout(page)).toHaveText('X +20 Y −08');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Move plate up' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(readout(page)).toHaveText('X +20 Y −16');
  await expect(page.getByRole('status').filter({ hasText: 'Blue plate offset' })).toHaveText('Blue plate offset: X 20, Y -16');
  await page.getByRole('button', { name: 'Reset' }).press('Enter');
  await expect(readout(page)).toHaveText('X +28 Y −08');
});

test('the supported contact link works; unavailable editions are not links', async ({ page }) => {
  await page.goto(route);
  await expect(page.getByRole('navigation', { name: 'Interactive editions' }).getByRole('link')).toHaveCount(1);
  await page.getByRole('link', { name: "Let's talk" }).click();
  await expect(page).toHaveURL(/\/#contact$/);
  await expect(page.locator('#contact')).toBeVisible();
});

test.describe('mobile proof', () => {
  const { defaultBrowserType, ...mobileOptions } = devices['Pixel 7'];
  test.use(mobileOptions);

  test('touch shifts the plate on a narrow screen without scrolling', async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 750 });
    await page.goto(route);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const reset = page.getByRole('button', { name: 'Reset' });
    await reset.scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: 'Move plate right' }).tap();
    await expect(readout(page)).toHaveText('X +36 Y −08');
    await reset.tap();
    await expect(readout(page)).toHaveText('X +28 Y −08');
    const start = await mark(page);
    const scrollBefore = await page.evaluate(() => window.scrollY);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x, y: start.y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x - 150 * start.scale, y: start.y - 95 * start.scale }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(readout(page)).toHaveText('X −96 Y −80');
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
  });
});