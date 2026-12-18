const { test, expect } = require('@playwright/test');

async function monitorAudio(page) {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    const AudioContext = window.AudioContext;
    window.AudioContext = class extends AudioContext {
      constructor(...args) {
        super(...args);
        const analyser = this.createAnalyser();
        const silent = this.createGain();
        silent.gain.value = 0;
        connect.call(analyser, silent);
        connect.call(silent, this.destination);
        const destination = this.destination;
        AudioNode.prototype.connect = function (target, ...options) {
          if (target === destination) connect.call(this, analyser);
          return connect.call(this, target, ...options);
        };
        const samples = new Float32Array(analyser.fftSize);
        window.getAudioPeak = () => {
          analyser.getFloatTimeDomainData(samples);
          return Math.max(...samples.map(Math.abs));
        };
      }
    };
  });
}

test('Play the work opens Launchpad and returns to Type Break', async ({ page }) => {
  await page.goto('/type-break/');
  await page.getByRole('navigation', { name: 'Interactive editions' }).getByRole('link', { name: /Launchpad/ }).click();
  await expect(page).toHaveURL(/\/launchpad\/$/);
  await expect(page.getByRole('heading', { level: 1, name: /Launchpad/i })).toBeVisible();
  await page.getByRole('navigation', { name: 'Interactive editions' }).getByRole('link', { name: /Type Break/ }).click();
  await expect(page).toHaveURL(/\/type-break\/$/);
});

test('the default Animals track can play pads without a cached legacy script', async ({ page }) => {
  await page.route(/\/launchpad\/launchpad\.js$/, route => route.abort());
  await page.goto('/launchpad/');
  await expect(page.getByRole('combobox', { name: 'Choose a track' })).toHaveValue('animals');
  await page.getByRole('button', { name: /Bass 1, key Q/ }).click();
  await expect(page.locator('#readout')).toHaveText(/Last hit: .*Bass 1/i);
});

test('Switchback plays its drop and pads locally without opening video', async ({ page }) => {
  await monitorAudio(page);
  const frames = [];
  page.on('frameattached', frame => frames.push(frame));
  await page.goto('/launchpad/');
  const tracks = page.getByRole('combobox', { name: 'Choose a track' });
  await tracks.selectOption('switchback');
  await expect(tracks.locator('option')).toHaveText(['Animals · Martin Garrix (synth cover)', 'Switchback', 'Afterhours', 'Neon Lift']);
  expect(await page.evaluate(() => typeof window.getAudioPeak)).toBe('undefined');
  await page.getByRole('button', { name: /Bass 1, key Q/ }).press('q');
  await page.waitForFunction(() => window.getAudioPeak?.() > 0.02);
  await page.getByRole('button', { name: 'Play drop' }).click();
  await expect(page.getByText(/Playing Switchback/)).toBeVisible();
  await expect(page.locator('[data-beat="1"]')).toHaveClass(/is-lit/);
  await page.waitForFunction(() => window.getAudioPeak?.() > 0.02);
  expect(frames).toHaveLength(0);
  await tracks.selectOption('neon');
  await expect(page.locator('[data-beat].is-lit')).toHaveCount(0);
  await page.getByRole('button', { name: 'Play backing loop' }).click();
  await expect(page.getByText(/Playing Neon Lift/)).toBeVisible();
});

test('the full-track guide advances automatically on every track', async ({ page }) => {
  await page.goto('/launchpad/');
  await page.locator('#preset').selectOption('switchback');
  const chart = page.getByRole('table', { name: 'Full track / 8 bars' });
  await expect(chart.getByRole('row')).toHaveCount(33);
  for (const section of ['1 Intro', '3 Build', '5 Drop', '7 Outro']) {
    await expect(chart.getByRole('cell', { name: section, exact: true })).toBeVisible();
  }
  const groups = (await chart.locator('tbody kbd').allTextContents()).filter(text => text !== '·');
  expect(groups).toContain('1+Q+A');
  expect(groups).toContain('V');
  for (const value of ['animals', 'afterhours', 'neon', 'switchback']) {
    await page.locator('#preset').selectOption(value);
    await expect(page.getByRole('button', { name: /practice/i })).toHaveCount(0);
    await page.locator('#transport').click();
    await expect(page.locator('#play-cue')).toContainText('Beat 2');
    await page.locator('#transport').click();
  }
  const current = chart.locator('[aria-current="step"]');
  await expect(current).toHaveCount(0);
  await expect(page.locator('.is-cued')).toHaveCount(0);
});

test('backing audio leaves the waveform flat until the player hits a pad', async ({ page }) => {
  await page.goto('/launchpad/');
  await page.locator('#preset').selectOption('switchback');
  const wave = page.locator('#pad-wave');
  const flat = await wave.getAttribute('d');
  await page.getByRole('button', { name: 'Play drop' }).click();
  await expect(page.getByText(/Playing Switchback/)).toBeVisible();
  await expect(page.locator('[data-beat="1"]')).toHaveClass(/is-lit/);
  await expect(wave).toHaveAttribute('d', flat);
  await page.keyboard.press('2');
  await expect(page.locator('#readout')).toHaveText(/Last hit: Clap/);
  await expect(wave).not.toHaveAttribute('d', flat);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(wave).toHaveAttribute('d', flat);
});

test('letter shortcuts are scoped to the instrument; focused pads use native keyboard activation', async ({ page }) => {
  await page.goto('/launchpad/');
  await expect(page.getByRole('group', { name: 'Playing layout' })).toBeHidden();
  await expect(page.getByRole('group', { name: 'Sound pads' })).toBeVisible();
  const readout = page.locator('#readout');
  const before = await readout.textContent();
  await page.keyboard.press('q');
  await expect(readout).toHaveText(before.trim());
  const instrument = page.locator('#instrument');
  await instrument.focus();
  await page.keyboard.press('q');
  await expect(readout).toHaveText(/Last hit: .*Bass 1/i);
  await page.keyboard.press('2');
  await expect(readout).toHaveText(/Last hit: .*Clap/i);
  await instrument.getByRole('button', { name: /Sweep/i }).press('Enter');
  await expect(readout).toHaveText(/Last hit: .*Sweep/i);
  await page.keyboard.press('Escape');
  await expect(page.locator('#sound-status')).toHaveText(/Stopped/);
});

test('the backing loop plays, lights the beat, stops on preset change, and restarts', async ({ page }) => {
  await monitorAudio(page);
  await page.goto('/launchpad/');
  await page.getByRole('combobox', { name: 'Choose a track' }).selectOption('neon');
  const transport = page.getByRole('button', { name: 'Play backing loop' });
  const status = page.locator('#sound-status');
  await expect(transport).toBeVisible();
  expect(await page.evaluate(() => typeof window.getAudioPeak)).toBe('undefined');
  await expect(page.locator('[data-beat].is-lit')).toHaveCount(0);
  await transport.click();
  await expect(status).toHaveText(/Playing Neon Lift/);
  await page.waitForFunction(() => window.getAudioPeak?.() > 0.02);
  await expect(page.locator('[data-beat="1"]')).toHaveClass(/is-lit/);
  await page.locator('#preset').selectOption('afterhours');
  await expect(status).toHaveText(/Afterhours selected/);
  await expect(transport).toBeVisible();
  await expect(page.locator('[data-beat].is-lit')).toHaveCount(0);
  await page.locator('#preset').selectOption('neon');
  await expect(page.locator('#track-name')).toHaveText('Neon Lift');
  await transport.click();
  await expect(status).toHaveText(/Playing Neon Lift/);
  await page.waitForFunction(() => window.getAudioPeak?.() > 0.02);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(status).toHaveText(/Stopped/);
  await expect(page.locator('[data-beat].is-lit')).toHaveCount(0);
  const peakAfterStop = await page.evaluate(async () => {
    let peak = 0;
    for (let sample = 0; sample < 10; sample++) {
      await new Promise(resolve => setTimeout(resolve, 125));
      peak = Math.max(peak, window.getAudioPeak());
    }
    return peak;
  });
  expect(peakAfterStop).toBeLessThan(0.001);
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 780 } });

  test('the mobile drum cue and waveform are visible in Slide mode', async ({ page }) => {
    await page.goto('/launchpad/');
    await page.locator('#slide-layout').tap();
    await page.getByRole('button', { name: 'Play drop' }).tap();
    const kick = page.getByRole('group', { name: 'Drums' }).getByRole('button', { name: 'Kick' });
    await expect(kick).toHaveClass(/is-cued/);
    const wave = page.locator('#pad-wave');
    await expect(page.locator('.poster-mark svg')).toBeVisible();
    await kick.tap();
    await expect(page.locator('#readout')).toHaveText('Last hit: Kick');
    await expect(wave).not.toHaveAttribute('d', 'M12 58H436');
  });

  test('Animals accepts touch hits without a practice step', async ({ page }) => {
    await page.goto('/launchpad/');
    await expect(page.locator('#preset')).toHaveValue('animals');
    const pads = page.getByRole('group', { name: 'Sound pads' });
    await expect(pads.getByRole('button')).toHaveCount(16);
    await pads.getByRole('button', { name: 'Kick, key 1' }).tap();
    await expect(page.locator('#readout')).toContainText('Kick');
    await page.locator('#slide-layout').tap();
    await expect(page.getByRole('group', { name: 'Drums' })).toBeVisible();
  });

  test('Slide mode fits a phone, switches sounds, and offers the 16-pad grid', async ({ page }) => {
    await page.goto('/launchpad/');
    await page.locator('#slide-layout').tap();
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await expect(page.locator('#instrument')).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.getByRole('button', { name: 'Slide' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('group', { name: 'Sound pads' })).toBeHidden();
    await page.getByRole('group', { name: 'Drums' }).getByRole('button', { name: 'Kick' }).tap();
    await expect(page.locator('#readout')).toHaveText('Last hit: Kick');
    await page.getByLabel('01 / Notes').selectOption('chord');
    await page.getByRole('button', { name: 'Sweep', exact: true }).tap();
    await expect(page.locator('#readout')).toHaveText('Last hit: Sweep');
    await page.getByRole('combobox', { name: 'Choose a track' }).selectOption('neon');
    await page.getByRole('button', { name: 'Play backing loop' }).tap();
    await expect(page.locator('#sound-status')).toHaveText(/Playing Neon Lift/);
    await page.getByRole('button', { name: '16 pads' }).tap();
    await expect(page.getByRole('group', { name: 'Sound pads' }).getByRole('button')).toHaveCount(16);
    await expect(page.getByRole('group', { name: 'Note strip' })).toBeHidden();
    await expect(page.locator('#sound-status')).toHaveText(/Playing Neon Lift/);
    await page.getByRole('button', { name: 'Stop', exact: true }).tap();
    await expect(page.locator('#sound-status')).toHaveText(/Stopped/);
  });

  test('a touch slide plays successive notes without moving the page', async ({ page, context }) => {
    await page.goto('/launchpad/');
    await page.locator('#slide-layout').tap();
    const readout = page.locator('#readout');
    await page.getByRole('group', { name: 'Drums' }).getByRole('button', { name: 'Hat' }).tap();
    await expect(readout).toHaveText('Last hit: Hat');
    await page.getByLabel('01 / Notes').selectOption('lead');
    const strip = page.getByRole('group', { name: 'Note strip' });
    await strip.scrollIntoViewIfNeeded();
    const points = await strip.getByRole('button').evaluateAll(buttons => buttons.map(button => {
      const bounds = button.getBoundingClientRect();
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    }));
    const before = await page.evaluate(() => window.scrollY);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]] });
    for (const slot of [1, 2, 3]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [points[slot]] });
      await expect(readout).toHaveText(`Last hit: Lead ${slot + 1}`);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(readout).toHaveText('Last hit: Lead 4');
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
    await strip.getByRole('button', { name: 'Lead 1' }).tap();
    await expect(readout).toHaveText('Last hit: Lead 1');
  });
});
test('Animals synth drop plays and shows the final fill', async ({ page }) => {
  await monitorAudio(page);
  await page.goto(process.env.DROP_FILE || '/launchpad/');
  const select = page.locator('#preset');
  await expect(select.locator('option').first()).toHaveAttribute('value', 'animals');
  await expect(page.locator('#track-name')).toHaveText('Animals');
  await expect(select).toHaveValue('animals');
  await page.getByRole('button', { name: 'Play drop' }).click();
  await expect(page.locator('#sound-status')).toContainText('Playing Animals');
  await page.waitForFunction(() => window.getAudioPeak?.() > 0.02);
  await expect(page.locator('iframe,video')).toHaveCount(0);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.locator('td[aria-current="step"]')).toHaveCount(0);
  const groups = await page.locator('#beat-chart-body kbd').allTextContents();
  expect(groups).toHaveLength(128);
  expect(groups.slice(-3)).toEqual(['D', '3+S', 'A']);
  await expect(page.locator('#practice')).toHaveCount(0);
  await select.selectOption('switchback');
  await expect(page.locator('#beat-chart-body kbd')).toHaveCount(128);
});
