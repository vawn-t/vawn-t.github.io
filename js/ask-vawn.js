(() => {
  'use strict';

  const limit = 280;
  const turnstileScript = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  const handoffKey = 'ask-vawn:handoff';
  const sources = new Map([
    ['about', { label: 'About Vawn', href: '../#about' }],
    ['skills', { label: 'Vawn’s skills', href: '../#skills' }],
    ['contact', { label: 'Contact Vawn', href: '../#contact' }],
    ['portfolio', { template: 'ask-portfolio-source' }],
  ]);
  const replyLabels = new Map([
    ['answer', ''],
    ['out_of_scope', 'Outside the portfolio: '],
    ['unknown', 'Not in the public profile: '],
  ]);
  const lengthError = `Keep your question to ${limit} characters or fewer.`;
  const unavailableError = 'Chat is currently unavailable. You can still email Vawn.';
  const failureMessages = new Map([
    [400, 'That question couldn’t be sent. Check the text and try again.'],
    [401, 'Your session expired. Retry to start a new one.'],
    [403, 'Verification didn’t go through. Please retry.'],
    [413, lengthError],
    [429, 'The chat limit has been reached. Try again later.'],
    [503, 'Chat is temporarily unavailable. Try again or email Vawn.'],
    ['unconfigured', unavailableError],
    ['verification', 'Verification couldn’t finish. Please retry.'],
  ]);

  function readConfig() {
    const { apiBaseUrl, turnstileSiteKey, localPreview } = window.ASK_VAWN_CONFIG ?? {};
    if (!window.isSecureContext || !window.crypto?.randomUUID || typeof apiBaseUrl !== 'string') return null;
    try {
      const url = new URL(apiBaseUrl);
      if (url.username || url.password || url.search || url.hash) return null;
      if (localPreview === true) {
        const { origin, protocol, hostname } = window.location;
        if (protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(hostname)
          || url.origin !== origin || url.pathname !== '/') return null;
        return { base: origin, localPreview: true };
      }
      if (url.protocol !== 'https:' || typeof turnstileSiteKey !== 'string' || !turnstileSiteKey.trim()) return null;
      return { base: url.href.replace(/\/+$/, ''), siteKey: turnstileSiteKey.trim() };
    } catch {
      return null;
    }
  }

  let loadingTurnstile;
  function loadTurnstile() {
    if (!loadingTurnstile) {
      loadingTurnstile = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = turnstileScript;
        script.async = true;
        const timer = window.setTimeout(fail, 12000);
        function fail() {
          window.clearTimeout(timer);
          script.remove();
          reject('verification');
        }
        script.onerror = fail;
        script.onload = () => {
          if (typeof window.turnstile?.render !== 'function') return fail();
          window.clearTimeout(timer);
          resolve(window.turnstile);
        };
        document.head.append(script);
      }).catch(error => {
        loadingTurnstile = undefined;
        throw error;
      });
    }
    return loadingTurnstile;
  }

  async function verifyVisitor(mount, siteKey) {
    const turnstile = await loadTurnstile();
    let widget;
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        const fail = () => {
          reject('verification');
          return true;
        };
        timer = window.setTimeout(fail, 90000);
        try {
          widget = turnstile.render(mount, {
            sitekey: siteKey,
            action: 'chat_start',
            appearance: 'interaction-only',
            size: mount.clientWidth < 300 ? 'compact' : 'normal',
            retry: 'never',
            'refresh-expired': 'never',
            'response-field': false,
            callback: token => typeof token === 'string' && token && token !== 'local-preview' ? resolve(token) : fail(),
            'error-callback': fail,
            'expired-callback': fail,
            'timeout-callback': fail,
            'unsupported-callback': fail,
          });
          if (widget == null) fail();
        } catch {
          fail();
        }
      });
    } finally {
      window.clearTimeout(timer);
      if (widget != null) {
        try { turnstile.remove(widget); } catch { /* The widget may already be gone. */ }
      }
      mount.replaceChildren();
    }
  }

  async function post(base, path, payload, token, timeout = 20000) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeout);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    try {
      const response = await fetch(`${base}/v1/${path}`, {
        method: 'POST', headers, body: JSON.stringify(payload), signal: controller.signal,
        credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw response.status;
      return await response.json();
    } finally {
      window.clearTimeout(timer);
    }
  }

  function readSession(data) {
    const expiresAt = typeof data?.expiresAt === 'string' ? Date.parse(data.expiresAt) : data?.expiresAt;
    if (typeof data?.sessionToken !== 'string' || !data.sessionToken.trim()
      || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw 503;
    return { token: data.sessionToken, expiresAt };
  }

  function readAnswer(data) {
    if (!replyLabels.has(data?.kind) || typeof data.text !== 'string' || !data.text.trim()
      || !Array.isArray(data.sourceIds)) throw 503;
    const paragraphs = data.text.trim().split(/\r?\n[^\S\r\n]*\r?\n\s*/);
    const label = replyLabels.get(data.kind);
    const explicitTitle = typeof data.title === 'string' ? data.title.trim() : '';
    const title = data.kind === 'answer' ? explicitTitle || (paragraphs.length > 1 ? paragraphs.shift() : '') : '';
    paragraphs[0] = label + paragraphs[0];
    const sourceId = data.sourceIds.includes('portfolio') ? 'portfolio' : data.sourceIds.find(id => sources.has(id));
    return { title, paragraphs, source: sources.get(sourceId) };
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function renderReply(turn, { title, paragraphs, source }) {
    const response = node('div', 'ask-response');
    const byline = node('div', 'ask-byline');
    const avatar = node('div', 'ask-avatar', 'v.');
    avatar.setAttribute('aria-hidden', 'true');
    byline.append(avatar, node('span', '', 'Vawn Tran'));
    const copy = node('div', 'ask-response-copy');
    if (title) copy.append(node('h2', '', title));
    for (const paragraph of paragraphs) copy.append(node('p', '', paragraph));
    response.append(byline, copy);
    if (source?.template) {
      response.append(document.getElementById(source.template).content.cloneNode(true));
    } else if (source) {
      const link = node('a', 'ask-source', `Source: ${source.label}`);
      link.href = source.href;
      response.append(link);
    }
    turn.append(response);
  }

  function init(root) {
    const form = root.querySelector('form');
    const field = form.querySelector('input');
    const send = form.querySelector('button');
    const mount = root.querySelector('.ask-verification');
    const status = root.querySelector('.ask-status');
    const retryButton = root.querySelector('.ask-retry');
    const welcome = root.querySelector('.ask-welcome');
    const conversation = root.querySelector('.ask-conversation');
    const log = root.querySelector('.ask-log');
    const config = readConfig();
    const locale = /^vi(?:-|$)/i.test(navigator.language) ? 'vi' : 'en';
    let busy = false;
    let composing = false;
    let session;
    let failed;

    function setStatus(text, error = false) {
      status.textContent = text;
      status.toggleAttribute('data-error', error);
    }

    function checkDraft(message, requireText = false) {
      const length = Array.from(message).length;
      const error = length > limit ? lengthError : requireText && !length ? 'Enter a question before sending.' : '';
      if (error) {
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-describedby', status.id);
        setStatus(error, true);
      } else if (field.hasAttribute('aria-invalid')) {
        field.removeAttribute('aria-invalid');
        field.removeAttribute('aria-describedby');
        setStatus('');
      }
      return !error;
    }

    function normalized(value) { return value.normalize('NFC').trim(); }

    function setBusy(value) {
      busy = value;
      field.readOnly = value;
      send.disabled = value;
      root.querySelectorAll('.ask-prompts .ask-prompt').forEach(button => {
        if (value) button.setAttribute('aria-disabled', 'true');
        else button.removeAttribute('aria-disabled');
      });
    }

    async function submit(value, retryTurn) {
      if (busy || composing) return;
      const message = normalized(value);
      if (!checkDraft(message, true)) {
        field.focus();
        return;
      }
      if (!config) {
        setStatus(unavailableError, true);
        return;
      }

      const turn = retryTurn ?? { message, element: node('div', 'ask-turn') };
      const continuing = log.childElementCount > 0;
      const moveFocus = document.activeElement === retryButton
        || document.activeElement === send || document.activeElement?.matches('.ask-prompts button');
      if (!retryTurn) {
        const bubble = node('p', 'ask-user');
        bubble.append(node('span', 'ask-visually-hidden', 'You: '), document.createTextNode(message));
        turn.element.append(bubble);
        log.append(turn.element);
        welcome.hidden = true;
        conversation.hidden = false;
        root.classList.add('is-conversation');
        field.value = '';
      }
      failed = undefined;
      retryButton.hidden = true;
      if (moveFocus) field.focus({ preventScroll: true });
      setBusy(true);
      try {
        if (!session || session.expiresAt <= Date.now()) {
          session = undefined;
          turn.payload = undefined;
          setStatus(config.localPreview ? 'Starting a session…' : 'Checking that you’re not a bot…');
          const turnstileToken = config.localPreview ? 'local-preview' : await verifyVisitor(mount, config.siteKey);
          session = readSession(await post(config.base, 'session', { turnstileToken }));
        }
        setStatus('Getting an answer…');
        if (continuing) form.scrollIntoView({ block: 'nearest' });
        turn.payload ??= { requestId: crypto.randomUUID(), message, locale };
        const result = readAnswer(await post(config.base, 'chat', turn.payload, session.token,
          120000));
        setStatus('');
        renderReply(turn.element, result);
        if (continuing) turn.element.querySelector('.ask-byline').scrollIntoView({ block: 'nearest' });
      } catch (error) {
        if (error === 401) session = undefined;
        failed = turn;
        setStatus(failureMessages.get(error) ?? 'Couldn’t reach the chat service. Please retry.', true);
        retryButton.hidden = false;
        retryButton.scrollIntoView({ block: 'nearest' });
      } finally {
        setBusy(false);
      }
    }

    field.addEventListener('input', () => { if (!busy && !composing) checkDraft(normalized(field.value)); });
    field.addEventListener('compositionstart', () => { composing = true; });
    field.addEventListener('compositionend', () => {
      composing = false;
      if (!busy) checkDraft(normalized(field.value));
    });
    field.addEventListener('keydown', event => {
      if (event.key === 'Enter' && (event.isComposing || composing || event.keyCode === 229)) event.preventDefault();
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      submit(field.value);
    });
    root.addEventListener('click', event => {
      const prompt = event.target.closest('.ask-prompts button');
      if (prompt) submit(prompt.textContent);
    });
    retryButton.addEventListener('click', () => { if (failed) submit(failed.message, failed); });

    try {
      const handoff = sessionStorage.getItem(handoffKey);
      sessionStorage.removeItem(handoffKey);
      if (handoff && normalized(handoff)) {
        field.value = handoff;
        if (config) submit(handoff);
      }
    } catch { /* The route works without browser storage. */ }
  }

  const root = document.querySelector('.ask-vawn');
  if (root) init(root);
})();
