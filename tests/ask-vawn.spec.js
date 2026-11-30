const path = require('node:path');
const { test, expect } = require('@playwright/test');

const origin = 'http://127.0.0.1:4173';
const api = 'https://ask-vawn.test';
const challenge = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const starter = 'If we worked together, what could you own?';
const followup = 'Can I see the mobile layout?';
const key = 'ask-vawn:handoff';
const log = page => page.getByRole('log', { name: 'Conversation' });
const field = page => page.getByRole('textbox', { name: 'Your question' });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const status = page => page.getByRole('status');
const session = (token = 'test-session') => ({ json: { sessionToken: token, expiresAt: Date.now() + 300_000 } });
const reply = (text, sourceIds = [], title) => ({ json: { kind: 'answer', text, sourceIds, title } });

async function setup(page, { config = { apiBaseUrl: api, turnstileSiteKey: 'public-key' }, verify = true, respond } = {}) {
  const requests = [];
  const events = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.href === challenge || url.pathname.startsWith('/v1/')) events.push(url.pathname);
  });
  if (config) await page.route('**/js/ask-vawn-config.js', route => route.fulfill({
    contentType: 'application/javascript', body: `window.ASK_VAWN_CONFIG = ${JSON.stringify(config)};`,
  }));
  await page.route(challenge, route => verify === 'blocked' ? route.abort('blockedbyclient') : route.fulfill({
    contentType: 'application/javascript',
    body: `window.turnstile = { render(mount, options) {
      if (options.sitekey !== 'public-key' || options.action !== 'chat_start') throw new Error('Invalid widget config');
      setTimeout(() => ${verify ? "options.callback('challenge-token')" : "options['error-callback']()"}, 0);
      return 'widget';
    }, remove() {} };`,
  }));
  await page.route('**/v1/**', async route => {
    const req = route.request();
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const call = { path: new URL(req.url()).pathname, authorization: req.headers().authorization, body: req.postDataJSON() };
    requests.push(call);
    if (!respond) return route.abort('blockedbyclient');
    return route.fulfill({ headers, ...await respond(call, requests) });
  });
  return { requests, events, errors };
}

async function capture(page, name) {
  const dir = process.env.ASK_VAWN_SCREENSHOTS;
  if (!dir) return;
  await page.evaluate(async () => { await document.fonts.ready; document.activeElement.blur(); });
  await page.mouse.move(0, 0);
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
}

const fixtureTitle = 'I can take a design through to a working interface.';
const fixtureText = 'Take my portfolio: the same four chapters run sideways on desktop and stack on a phone. Each chapter has its own link, so you can share Contact without sending someone back to the intro.';
for (const width of [1440, 390]) {
  test(`Subframe layouts and API-backed multi-turn chat at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { events, requests, errors } = await setup(page, {
      respond: (call, calls) => call.path === '/v1/session' ? session()
        : calls.length === 2 ? reply(fixtureText, ['portfolio'], fixtureTitle)
        : calls.length === 3 ? reply('The chapters stack on mobile.', ['about'])
        : { json: { kind: 'unknown', text: 'Not published.', sourceIds: [] } },
    });
    await page.goto('/ask-vawn/');
    await expect(page.getByRole('heading', { name: 'Hello, I’m Vawn.' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Back to portfolio/ })).toHaveAttribute('href', '../#intro');
    await expect(page.getByRole('link', { name: 'Email Vawn' })).toHaveAttribute('href', 'mailto:vantc.99@gmail.com');
    await expect(page.getByRole('group', { name: 'Suggested questions' }).getByRole('button')).toHaveCount(3);
    expect(events).toEqual([]);
    await capture(page, `welcome-${width}`);
    await button(page, starter).press('Enter');
    await expect(field(page)).toBeFocused();
    await expect(page.getByRole('heading', { name: fixtureTitle })).toBeVisible();
    await expect(log(page)).toContainText(fixtureText);
    await expect(log(page).getByRole('link', { name: /One site, two reading directions/ })).toHaveAttribute('href', '../#intro');
    await expect(log(page)).toContainText(`You: ${starter}`);
    await expect(log(page)).toContainText('Vawn Tran');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 390) expect(await page.locator('.ask-portfolio-source').evaluate(el => getComputedStyle(el).flexDirection)).toBe('column');
    await capture(page, `conversation-${width}`);
    await button(page, followup).click();
    await expect(log(page)).toContainText('The chapters stack on mobile.');
    await expect(log(page).getByRole('link', { name: 'Source: About Vawn' })).toHaveAttribute('href', '../#about');
    await field(page).fill('What else?');
    await button(page, 'Send').click();
    await expect(log(page)).toContainText('Not in the public profile: Not published.');
    await expect(log(page).locator('.ask-turn')).toHaveCount(3);
    await expect(log(page).locator('.ask-user').nth(1)).toHaveText(`You: ${followup}`);
    expect(events).toEqual(['/turnstile/v0/api.js', '/v1/session', '/v1/chat', '/v1/chat', '/v1/chat']);
    expect(requests[0]).toEqual({ path: '/v1/session', authorization: undefined, body: { turnstileToken: 'challenge-token' } });
    for (const [i, message] of [starter, followup, 'What else?'].entries()) {
      expect(requests[i + 1]).toEqual({ path: '/v1/chat', authorization: 'Bearer test-session',
        body: { requestId: expect.stringMatching(/^[0-9a-f-]{36}$/), message, locale: 'en' } });
    }
    expect(new Set(requests.slice(1).map(call => call.body.requestId)).size).toBe(3);
    expect(await page.evaluate(() => ({ local: { ...localStorage }, tab: { ...sessionStorage }, cookie: document.cookie })))
      .toEqual({ local: {}, tab: {}, cookie: '' });
    expect(errors).toEqual([]);
  });
}

for (const configured of [false, true]) {
  test(`one-time private handoff when configured=${configured}`, async ({ page }) => {
    await page.addInitScript(k => {
      if (!sessionStorage.getItem('test-seeded')) {
        sessionStorage.setItem('test-seeded', 'yes');
        sessionStorage.setItem(k, 'A private draft?');
      }
    }, key);
    const { requests, events } = await setup(page, {
      ...(configured ? {} : { config: null }),
      respond: call => call.path === '/v1/session' ? session() : reply('An API reply.'),
    });
    await page.goto('/ask-vawn/');
    expect(await page.evaluate(k => sessionStorage.getItem(k), key)).toBeNull();
    await expect(page).toHaveURL(`${origin}/ask-vawn/`);
    if (configured) {
      await expect(log(page)).toContainText('An API reply.');
      expect(requests[1].body.message).toBe('A private draft?');
    } else {
      await expect(page.getByRole('heading', { name: 'Hello, I’m Vawn.' })).toBeVisible();
      await expect(field(page)).toBeEditable();
      await expect(field(page)).toHaveValue('A private draft?');
      await expect(status(page)).toBeEmpty();
      await button(page, starter).click();
      await expect(status(page)).toContainText('Chat is currently unavailable');
      await expect(field(page)).toHaveValue('A private draft?');
      expect(events).toEqual([]);
    }
    const requestCount = requests.length;
    await page.reload();
    await expect(field(page)).toHaveValue('');
    expect(requests).toHaveLength(requestCount);
  });
}

test('portfolio form and suggestion hand off to the separate chat route', async ({ page }) => {
  const { requests } = await setup(page, {
    respond: call => call.path === '/v1/session' ? session() : reply('Actual API response.'),
  });
  for (const message of ['Typed on the portfolio?', starter]) {
    await page.goto('/');
    const entry = page.getByRole('region', { name: 'Ask Vawn' });
    if (message === starter) {
      await entry.getByRole('button', { name: starter }).click();
    } else {
      await entry.getByRole('textbox').fill(message);
      await entry.getByRole('textbox').press('Enter');
    }
    await expect(page).toHaveURL(`${origin}/ask-vawn/`);
    await expect(log(page)).toContainText('Actual API response.');
    expect(requests.at(-1).body.message).toBe(message);
    expect(await page.evaluate(k => sessionStorage.getItem(k), key)).toBeNull();
    await page.getByRole('link', { name: /Back to portfolio/ }).click();
    await expect(page).toHaveURL(`${origin}/#intro`);
  }
});

test('reply content stays plain text and source links are allowlisted', async ({ page }) => {
  const raw = '<img src=x onerror=alert(1)> https://untrusted.test';
  const { errors } = await setup(page, { respond: call => call.path === '/v1/session' ? session()
    : reply(`${raw}\n\nFirst paragraph.\n\nSecond paragraph.`, ['javascript:alert(1)', '__proto__', 'skills']) });
  await page.goto('/ask-vawn/');
  await button(page, starter).click();
  await expect(page.getByRole('heading', { name: raw })).toBeVisible();
  await expect(log(page).locator('.ask-response-copy p')).toHaveText(['First paragraph.', 'Second paragraph.']);
  await expect(log(page).locator('img')).toHaveCount(0);
  await expect(log(page).getByRole('link')).toHaveCount(1);
  await expect(log(page).getByRole('link')).toHaveAttribute('href', '../#skills');
  expect(errors).toEqual([]);
});

test.describe('NFC and input methods', () => {
  test.use({ locale: 'vi-VN' });
  test('rejects invalid drafts without verification; submits 280 normalized points after IME', async ({ page }) => {
    const { events, requests } = await setup(page, { respond: call => call.path === '/v1/session' ? session() : reply('Vawn dùng React Native.') });
    await page.goto('/ask-vawn/');
    await button(page, 'Send').click();
    await expect(status(page)).toContainText('Enter a question');
    const draft = 'a\u0301'.repeat(279) + '🙂';
    await field(page).fill(draft + '🙂');
    await field(page).press('Enter');
    await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(status(page)).toContainText('280 characters or fewer');
    await field(page).fill(draft);
    await field(page).dispatchEvent('compositionstart');
    await field(page).press('Enter');
    expect(events).toEqual([]);
    await field(page).dispatchEvent('compositionend');
    await field(page).press('Enter');
    await expect(log(page)).toContainText('Vawn dùng React Native.');
    expect(requests[1].body).toEqual({ requestId: expect.any(String), message: 'á'.repeat(279) + '🙂', locale: 'vi' });
  });
});

for (const verify of ['blocked', false]) {
  test(`verification failure (${verify}) leaves an explicit retry without calling the API`, async ({ page }) => {
    const { events } = await setup(page, { verify });
    await page.goto('/ask-vawn/');
    await field(page).fill('Can you tell me more?');
    await field(page).press('Enter');
    await expect(status(page)).toContainText('Verification couldn’t finish');
    await expect(log(page)).toContainText('Can you tell me more?');
    await expect(button(page, 'Retry')).toBeEnabled();
    expect(events).toEqual(['/turnstile/v0/api.js']);
  });
}

test('blocks duplicate pending sends; retries idempotently and renews expired sessions', async ({ page }) => {
  let sessions = 0;
  let chats = 0;
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const { requests, errors } = await setup(page, { respond: async call => {
    if (call.path === '/v1/session') return session(`session-${++sessions}`);
    switch (++chats) {
      case 1: await first; return { status: 503, json: { error: 'private backend detail' } };
      case 2: return { status: 429 };
      case 3: return { status: 401 };
      default: return { json: { kind: 'out_of_scope', text: 'Ask about the portfolio.', sourceIds: [] } };
    }
  } });
  await page.goto('/ask-vawn/');
  await field(page).fill('My question');
  try {
    await field(page).press('Enter');
    await expect(status(page)).toHaveText('Getting an answer…');
    await expect(button(page, 'Send')).toBeDisabled();
    await expect(field(page)).not.toBeEditable();
    await field(page).press('Enter');
    await expect.poll(() => requests.filter(call => call.path === '/v1/chat').length).toBe(1);
  } finally { release(); }
  await expect(status(page)).toContainText('temporarily unavailable');
  await expect(page.getByText('private backend detail')).toHaveCount(0);
  await button(page, 'Retry').press('Enter');
  await expect(status(page)).toContainText('chat limit has been reached');
  await button(page, 'Retry').click();
  await expect(status(page)).toContainText('session expired');
  await button(page, 'Retry').click();
  await expect(log(page)).toContainText('Outside the portfolio: Ask about the portfolio.');
  await expect(log(page).locator('.ask-user')).toHaveCount(1);
  await expect(button(page, 'Retry')).toBeHidden();
  expect(requests.map(call => call.path)).toEqual(['/v1/session', '/v1/chat', '/v1/chat', '/v1/chat', '/v1/session', '/v1/chat']);
  expect(requests[1]).toEqual(requests[2]);
  expect(requests[2]).toEqual(requests[3]);
  expect(requests[5].authorization).toBe('Bearer session-2');
  expect(requests[5].body.requestId).not.toBe(requests[3].body.requestId);
  expect(errors).toEqual([]);
});

test('HTTP loopback preview sends local-preview to same-origin only', async ({ page }) => {
  const { events, requests } = await setup(page, { config: { apiBaseUrl: origin, localPreview: true },
    respond: call => call.path === '/v1/session' ? session('preview-session') : reply('A preview reply.') });
  await page.goto('/ask-vawn/');
  await button(page, starter).click();
  await expect(log(page)).toContainText('A preview reply.');
  expect(events).toEqual(['/v1/session', '/v1/chat']);
  expect(requests[0].body).toEqual({ turnstileToken: 'local-preview' });
  expect(requests[1].authorization).toBe('Bearer preview-session');
});

for (const wrongBase of ['http://localhost:4173', 'http://127.0.0.1:4174', `${origin}/not-root`, api]) {
  test(`private preview rejects ${wrongBase}`, async ({ page }) => {
    const { events } = await setup(page, { config: { apiBaseUrl: wrongBase, localPreview: true } });
    if (wrongBase === api) {
      await page.route(`${api}/ask-vawn/`, route => route.fulfill({ path: 'ask-vawn/index.html', contentType: 'text/html' }));
      await page.route(`${api}/js/ask-vawn.js`, route => route.fulfill({ path: 'js/ask-vawn.js', contentType: 'application/javascript' }));
      await page.route(`${api}/css/ask-vawn.css`, route => route.fulfill({ body: '', contentType: 'text/css' }));
    }
    await page.goto(wrongBase === api ? `${api}/ask-vawn/` : '/ask-vawn/');
    await button(page, starter).click();
    await expect(status(page)).toContainText('Chat is currently unavailable');
    expect(events).toEqual([]);
  });
}
