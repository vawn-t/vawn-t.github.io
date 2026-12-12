const { test, expect } = require('@playwright/test');

test('all three editions link in order and identify the current page', async ({ page }) => {
  const editions = page.getByRole('navigation', { name: 'Interactive editions' });
  const routes = ['/type-break/', '/field-frequency/', '/launchpad/'];
  await page.goto(routes[0]);
  for (const index of [0, 1, 2, 0]) {
    if (!page.url().endsWith(routes[index])) await editions.getByRole('link').nth(index).click();
    await expect(page).toHaveURL(new RegExp(`${routes[index]}$`));
    await expect(editions.getByRole('link')).toHaveText(['01 Type Break', '02 Field Frequency', '03 Launchpad']);
    await expect(editions.locator('[aria-current="page"]')).toHaveText(/\S/);
    await expect(editions.getByRole('link').nth(index)).toHaveAttribute('aria-current', 'page');
  }
});

test('Misprint Studio is no longer served', async ({ request }) => {
  expect((await request.get('/misprint-studio/')).status()).toBe(404);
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

const directoryURL = 'https://*.api.radio-browser.info/json/stations/search?*';
const stations = [
  { stationuuid: '7ce50274-160a-43b6-a023-782897576f9e', name: 'VOV Giao thông Hà Nội', url_resolved: 'https://radio.test/traffic.wav' },
  { stationuuid: '3ca5b12f-75a1-45cd-87f6-181201bad084', name: 'VOV3', url_resolved: 'https://radio.test/music.wav' },
];

async function stubDirectory(page) {
  await page.route(directoryURL, route => route.fulfill({ json: stations }));
}

test('Field Frequency tunes by keyboard, preset and scan without autoplay', async ({ page }) => {
  await stubDirectory(page);
  await page.goto('/field-frequency/');
  const tuner = page.getByRole('slider', { name: 'Tune frequency' });
  await expect(tuner).toHaveAttribute('aria-valuetext', '91.0 MHz, VOV Giao thông Hà Nội');
  await tuner.press('ArrowRight');
  await expect(tuner).toHaveAttribute('aria-valuetext', '91.1 MHz, VOV Giao thông Hà Nội');
  await tuner.press('End');
  await expect(tuner).toHaveAttribute('aria-valuetext', '108.0 MHz, no listed station');
  await expect(page.getByRole('heading', { name: 'Between stations.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Listen live' })).toBeHidden();
  await page.getByRole('button', { name: '102.7 VOV3' }).click();
  await expect(tuner).toHaveAttribute('aria-valuetext', '102.7 MHz, VOV3');
  await page.getByRole('button', { name: 'Scan next listed station' }).click();
  await expect(page.getByRole('heading', { name: 'VOV Giao thông Hà Nội', exact: true })).toBeVisible();
  await expect(page.locator('audio')).toHaveJSProperty('currentSrc', '');
});

test('Field Frequency retries the directory and handles playback failure', async ({ page }) => {
  let available = false;
  await page.route(directoryURL, route => available ? route.fulfill({ json: stations }) : route.fulfill({ status: 503 }));
  await page.route('https://radio.test/**', route => route.fulfill({ status: 503 }));
  await page.goto('/field-frequency/');
  await expect(page.getByRole('heading', { name: 'Directory unavailable' })).toBeVisible();
  available = true;
  await page.getByRole('button', { name: 'Retry station directory' }).click();
  await page.getByRole('button', { name: 'Listen live' }).click();
  await expect(page.getByText(/Could not play this stream/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Listen live' })).toBeVisible();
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
    await stubDirectory(page);
    await page.goto('/field-frequency/');
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const dial = page.locator('#dial');
    await page.getByRole('button', { name: '102.7 VOV3' }).tap();
    await expect(page.getByRole('heading', { name: 'VOV3', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '91.0 VOV Giao thông Hà Nội' }).tap();
    await expect(page.getByRole('heading', { name: 'VOV Giao thông Hà Nội', exact: true })).toBeVisible();
    const { width } = await dial.boundingBox();
    const client = await context.newCDPSession(page);
    await touchAcross(client, dial, 0.20, 0.20 + 0.585 * (width - 8) / width);
    await expect(page.getByRole('heading', { name: 'VOV3', exact: true })).toBeVisible();
  });
});