const { test, expect } = require('@playwright/test');

test('all four editions link in order and identify the current page', async ({ page }) => {
  const editions = page.getByRole('navigation', { name: 'Interactive editions' });
  const routes = ['/misprint-studio/', '/type-break/', '/field-frequency/', '/launchpad/'];
  await page.goto(routes[0]);
  for (const index of [0, 1, 2, 3, 0]) {
    if (!page.url().endsWith(routes[index])) await editions.getByRole('link').nth(index).click();
    await expect(page).toHaveURL(new RegExp(`${routes[index]}$`));
    await expect(editions.getByRole('link')).toHaveText(['01 Misprint Studio', '02 Type Break', '03 Field Frequency', '04 Launchpad']);
    await expect(editions.locator('[aria-current="page"]')).toHaveText(/\S/);
    await expect(editions.getByRole('link').nth(index)).toHaveAttribute('aria-current', 'page');
  }
});

test('Type Break scores a broken letter, pauses, loses a ball, and resets', async ({ page }) => {
  await page.goto('/type-break/');
  await page.getByRole('button', { name: 'Play a round' }).click();
  await expect(page.getByRole('group', { name: 'Playfield' })).toBeFocused();
  await expect(page.locator('#score')).toHaveText('0100');
  await expect(page.locator('#bricks .broken rect')).toHaveCSS('fill', 'none');
  await page.keyboard.press('Space');
  await expect(page.getByRole('status').filter({ hasText: /Paused/ })).toBeVisible();
  const ball = page.locator('#ball');
  const before = await ball.getAttribute('cy');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(ball).toHaveAttribute('cy', before);
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Space');
  await expect(page.locator('#lives')).toHaveText('2');
  await expect(page.getByRole('group', { name: 'Arcade controls' }).getByRole('button', { name: 'Serve next ball' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.locator('#lives')).toHaveText('3');
  await expect(page.locator('#score')).toHaveText('0000');
  await expect(page.locator('#bricks .broken')).toHaveCount(0);
});

test('Field Frequency searches, tunes and opens concept notes', async ({ page }) => {
  await page.goto('/field-frequency/');
  const tuner = page.getByRole('slider', { name: 'Tune frequency' });
  await expect(tuner).toHaveAttribute('aria-valuetext', '94.7 MHz, Fieldwork');
  await tuner.press('ArrowRight');
  await expect(tuner).toHaveAttribute('aria-valuetext', '94.8 MHz, Fieldwork');
  await tuner.press('End');
  await expect(tuner).toHaveAttribute('aria-valuetext', '108.0 MHz, no signal');
  await expect(page.getByRole('heading', { name: 'Between stations.' })).toBeVisible();
  await page.getByRole('button', { name: '102.3 Trace' }).click();
  await expect(tuner).toHaveAttribute('aria-valuetext', '102.3 MHz, Trace');
  await page.getByText('Open Trace concept', { exact: true }).click();
  await expect(page.getByText(/puts source references/)).toBeVisible();
  await page.getByRole('button', { name: 'Tune to Fieldwork' }).click();
  await expect(page.getByRole('heading', { name: 'Fieldwork', exact: true })).toBeVisible();
  await page.goto('/field-frequency/#trace');
  await expect(tuner).toHaveAttribute('aria-valuetext', '102.3 MHz, Trace');
});

async function touchAcross(client, target, start, end) {
  await target.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await target.boundingBox();
  const point = ratio => ({ x: x + width * ratio, y: y + height / 2 });
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(start)] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(end)] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test.describe('touch editions at 320px', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 780 } });

  test('Type Break moves the paddle by drag or tap and starts a round', async ({ page, context }) => {
    await page.goto('/type-break/');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.getByRole('button', { name: 'Play a round' }).tap();
    const controls = page.getByRole('group', { name: 'Arcade controls' });
    await controls.getByRole('button', { name: 'Pause' }).tap();
    await expect(controls.getByRole('button', { name: 'Resume' })).toBeVisible();
    const paddle = page.locator('#paddle');
    const centered = (await paddle.boundingBox()).x;
    await controls.getByRole('button', { name: 'Move left' }).tap();
    await expect.poll(async () => (await paddle.boundingBox()).x).toBeLessThan(centered);
    const client = await context.newCDPSession(page);
    await touchAcross(client, page.locator('#paddle-zone'), 0.5, 0.75);
    await expect.poll(async () => (await paddle.boundingBox()).x).toBeGreaterThan(185);
  });

  test('Field Frequency can find a station by dragging the dial', async ({ page, context }) => {
    await page.goto('/field-frequency/');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const dial = page.locator('#dial');
    await page.getByRole('button', { name: '102.3 Trace' }).tap();
    await expect(page.getByRole('heading', { name: 'Trace', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '94.7 Fieldwork' }).tap();
    await expect(page.getByRole('heading', { name: 'Fieldwork', exact: true })).toBeVisible();
    const { width } = await dial.boundingBox();
    const client = await context.newCDPSession(page);
    await touchAcross(client, dial, 0.25, 0.25 + 0.38 * (width - 8) / width);
    await expect(page.getByRole('heading', { name: 'Trace', exact: true })).toBeVisible();
  });
});