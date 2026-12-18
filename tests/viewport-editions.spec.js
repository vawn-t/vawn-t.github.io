const { test, expect } = require('@playwright/test');
for (const [width, height] of [[1440,900],[1366,768],[1024,768],[820,1180],[390,844],[375,667],[320,568],[844,390]]) {
  test(`Launchpad fits without page scrolling at ${width}x${height}`, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 900 });
    await page.goto('/launchpad/');
    await page.evaluate(() => document.fonts.ready);
    for (const pad of await page.locator('[data-pad]').all()) {
      const box = await pad.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThan(height - 40);
    }
    await page.mouse.move(width - 10, height / 2);
    await page.mouse.wheel(0, 1000);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    expect(await page.evaluate(() => document.body.scrollHeight)).toBe(height);
    await page.locator('[data-pad="11"]').click();
    await expect(page.locator('#readout')).toContainText('Lead 4');
    if (width <= 820 || height <= 580) {
      await page.getByRole('button', { name: 'Guide', exact: true }).click();
      await expect(page.locator('.guide')).toBeVisible();
      await page.locator('.beat-chart-scroll').evaluate(el => el.scrollTop = 10000);
      expect(await page.locator('.beat-chart-scroll').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      await page.getByRole('button', { name: 'Back to pads' }).click();
      await expect(page.locator('#instrument')).toBeVisible();
    }
    await page.locator('#transport').click();
    await expect(page.locator('#sound-status')).toContainText('Playing Animals');
    await page.locator('#transport').click();
    await page.close();
  });
}
test('Type Break paddle has matching outward rounded caps', async ({ page }) => {
  await page.goto('/type-break/');
  const extents = await page.locator('#paddle path').evaluate(path => {
    const points = Array.from({ length: 2001 }, (_, i) => path.getPointAtLength(path.getTotalLength() * i / 2000).x);
    return [Math.min(...points), Math.max(...points)];
  });
  expect(extents[0]).toBeCloseTo(0, 1);
  expect(extents[1]).toBeCloseTo(100, 1);
});
