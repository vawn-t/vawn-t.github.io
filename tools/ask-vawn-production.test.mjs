import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProductionServer, readServerConfig } from './ask-vawn-preview.mjs';

const origin = 'https://vawn.space';
const host = 'api.vawn.space';
const fixtureApiKey = 'sk-fixture-not-a-real-secret';
const env = { OPENAI_API_KEY: fixtureApiKey, ASK_VAWN_MODE: 'production', TURNSTILE_SECRET_KEY: 'fixture-not-a-real-secret' };
const verified = { success: true, hostname: 'vawn.space', action: 'chat_start' };
const answer = { kind: 'answer', text: 'Vawn uses React.', title: 'React', sourceIds: ['skills'] };

async function production(t, { overrides = {}, fetchSiteverify = async () => Response.json(verified), fetchOpenAI, askModel } = {}) {
  const server = createProductionServer({ ...env, ...overrides }, { fetchSiteverify, fetchOpenAI, askModel }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const call = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port: server.address().port, path, method,
      headers: Object.fromEntries(Object.entries({ Host: host, Origin: origin,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }).filter(([, v]) => v !== null)),
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString();
        resolve({ status: res.statusCode, headers: res.headers, body: text ? JSON.parse(text) : null });
      });
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  const post = (path, body, headers) => call(path, { method: 'POST', headers, body });
  const start = (turnstileToken, headers) => post('/v1/session', { turnstileToken }, headers);
  const token = async challenge => {
    const res = await start(challenge);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.match(res.body.sessionToken, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(Math.abs(Date.parse(res.body.expiresAt) - Date.now() - 30 * 60_000) < 3000);
    return res.body.sessionToken;
  };
  const chat = (session, requestId, message = 'Does Vawn use React?', headers) => post('/v1/chat',
    { requestId, message, locale: 'en' }, { Authorization: `Bearer ${session}`, ...headers });
  return { call, start, token, chat };
}

test('production CLI configuration defaults and fails closed with no secret or malformed configuration', () => {
  assert.deepEqual(readServerConfig({ OPENAI_API_KEY: fixtureApiKey }), { mode: 'preview', port: 4173, apiKey: fixtureApiKey });
  const config = readServerConfig({ ...env, ASK_VAWN_PREVIEW_PORT: '7777' });
  assert.equal(config.port, 4174);
  assert.equal(config.publicHost, host);
  assert.deepEqual([...config.origins], [[origin, 'vawn.space']]);
  assert.equal(readServerConfig({ ...env, ASK_VAWN_PUBLIC_HOST: 'api.example.com' }).publicHost, 'api.example.com');
  for (const TURNSTILE_SECRET_KEY of [undefined, '', ' ', 'local-preview', '1x0000000000000000000000000000000AA',
    '2x0000000000000000000000000000000AA', '3x0000000000000000000000000000000AA']) {
    assert.throws(() => createProductionServer({ ...env, TURNSTILE_SECRET_KEY }), /TURNSTILE_SECRET_KEY/);
  }
  for (const ASK_VAWN_PUBLIC_HOST of ['', 'api.vawn.space:443', 'Api.vawn.space', '127.0.0.1', 'localhost']) {
    assert.throws(() => createProductionServer({ ...env, ASK_VAWN_PUBLIC_HOST }), /ASK_VAWN_PUBLIC_HOST/);
  }
  for (const ASK_VAWN_ALLOWED_ORIGINS of ['', '*', 'http://vawn.space', 'https://vawn.space/', 'https://vawn.space:443',
    'https://user@vawn.space', 'https://vawn.space,', 'https://127.0.0.1']) {
    assert.throws(() => createProductionServer({ ...env, ASK_VAWN_ALLOWED_ORIGINS }), /ASK_VAWN_ALLOWED_ORIGINS/);
  }
  assert.throws(() => readServerConfig({ ASK_VAWN_MODE: 'prod' }), /ASK_VAWN_MODE/);
  const cliEnv = { ...process.env, ASK_VAWN_MODE: 'production', OPENAI_API_KEY: fixtureApiKey };
  delete cliEnv.TURNSTILE_SECRET_KEY;
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL('./ask-vawn-preview.mjs', import.meta.url))],
    { env: cliEnv, encoding: 'utf8', timeout: 3000 });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /Production requires a real TURNSTILE_SECRET_KEY/);
  assert.equal(cli.stdout, '');
});

test('requires the API authority and exact origin; never serves static files', async t => {
  let providerCalls = 0;
  const { call, start } = await production(t, { fetchSiteverify: async () => {
    providerCalls++;
    return Response.json(verified);
  } });
  for (const headers of [
    { Host: '127.0.0.1:4174' }, { Host: `${host}:4174` }, { Host: `${host}.` }, { Host: host.toUpperCase() },
    { Host: 'other.vawn.space', 'X-Forwarded-Host': host, 'X-Forwarded-Proto': 'https' },
    { Origin: null }, { Origin: 'null' }, { Origin: `${origin}:443` }, { Origin: `${origin}/` },
    { Origin: 'https://www.vawn.space' }, { Origin: ['https://vawn.space', 'https://other.example'] },
  ]) {
    const res = await start('token', headers);
    assert.equal(res.status, 403, JSON.stringify(headers));
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  }
  for (const path of ['/', '/index.html', '/js/ask-vawn-config.js', '/v1/session?x=1', '/v1/chat/']) {
    assert.equal((await call(path)).status, 404, path);
  }
  assert.equal((await call('/v1/chat')).status, 405);
  assert.equal(providerCalls, 0);
  const res = await start('allowed', { Host: `${host}:443`, 'X-Forwarded-For': 'ignored' });
  assert.equal(res.status, 200);
  assert.equal(providerCalls, 1);
});

test('CORS allows only API preflights for POST/JSON/bearer and supports readable API errors', async t => {
  const { call, chat } = await production(t);
  const options = (path, headers) => call(path, { method: 'OPTIONS', headers: {
    'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type', ...headers,
  } });
  for (const path of ['/v1/session', '/v1/chat']) {
    const res = await options(path);
    assert.equal(res.status, 204);
    assert.equal(res.body, null);
    assert.equal(res.headers['access-control-allow-origin'], origin);
    assert.equal(res.headers['access-control-allow-methods'], 'POST');
    assert.equal(res.headers['access-control-allow-headers'], 'Authorization, Content-Type');
    assert.match(res.headers.vary, /Origin.*Access-Control-Request-Method.*Access-Control-Request-Headers/);
    assert.equal(res.headers['access-control-allow-credentials'], undefined);
  }
  assert.equal((await options('/')).status, 404);
  for (const headers of [
    { 'Access-Control-Request-Method': 'PUT' }, { 'Access-Control-Request-Method': null },
    { 'Access-Control-Request-Headers': 'X-Visitor' },
    { 'Access-Control-Request-Headers': ['authorization', 'content-type'] },
    { 'Access-Control-Request-Private-Network': 'true' },
  ]) assert.equal((await options('/v1/chat', headers)).status, 403);
  const disallowed = await options('/v1/chat', { Origin: 'https://untrusted.invalid' });
  assert.equal(disallowed.status, 403);
  assert.equal(disallowed.headers['access-control-allow-origin'], undefined);
  const missing = await chat('not-a-session', 'ask');
  assert.equal(missing.status, 401);
  assert.equal(missing.headers['access-control-allow-origin'], origin);
  assert.equal(missing.headers['cache-control'], 'no-store');
});

test('Siteverify must succeed with the exact action and current origin hostname; malformed or failed replies issue no session', async t => {
  const outcomes = {
    mismatch: { ...verified, hostname: 'other.example' },
    wrong_action: { ...verified, action: 'other' },
    missing_action: { success: true, hostname: verified.hostname },
    rejected: { success: false, 'error-codes': ['timeout-or-duplicate'] },
    internal: { success: false, 'error-codes': ['internal-error'] },
    invalid: { ...verified, success: 'true' },
    malformed: 'broken JSON', oversized: ' '.repeat(8193), offline: null, bad_status: null,
    good: verified, second: { ...verified, hostname: 'other.example' },
  };
  const seen = [];
  const { start, chat } = await production(t, {
    overrides: { ASK_VAWN_ALLOWED_ORIGINS: `${origin}, https://other.example` },
    fetchSiteverify: async (url, init) => {
      assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
      assert.equal(init.method, 'POST');
      assert.equal(init.redirect, 'error');
      assert.equal(init.credentials, 'omit');
      assert.ok(init.signal instanceof AbortSignal);
      assert.equal(init.headers['Content-Type'], 'application/json');
      const payload = JSON.parse(init.body);
      assert.deepEqual(payload, { secret: env.TURNSTILE_SECRET_KEY, response: payload.response });
      seen.push(payload.response);
      const outcome = outcomes[payload.response];
      if (payload.response === 'offline') throw new Error('Network unavailable');
      if (payload.response === 'bad_status') return Response.json(verified, { status: 500 });
      return typeof outcome === 'string' ? new Response(outcome) : Response.json(outcome);
    },
  });
  for (const value of ['local-preview', '', ' ', 'x'.repeat(2049), {}]) {
    assert.equal((await start(value)).status, 403);
  }
  assert.deepEqual(seen, []);
  for (const name of ['mismatch', 'wrong_action', 'missing_action', 'rejected']) {
    assert.deepEqual((await start(name)).body, { error: 'verification_required' });
  }
  for (const name of ['internal', 'invalid', 'malformed', 'oversized', 'offline', 'bad_status']) {
    const res = await start(name);
    assert.equal(res.status, 503);
    assert.deepEqual(res.body, { error: 'verification_unavailable' });
  }
  const success = await start('good');
  assert.equal(success.status, 200);
  const replay = await start('good');
  assert.equal(replay.status, 403);
  assert.equal(seen.filter(token => token === 'good').length, 1);
  const other = { Origin: 'https://other.example' };
  assert.equal((await start('second', other)).status, 200);
  assert.equal((await chat(success.body.sessionToken, 'different-origin', 'React?', other)).status, 401);
});

test('bounds simultaneous verification, the global verification rate, and total sessions', async t => {
  let clockAdvance = 0;
  const now = performance.now.bind(performance);
  t.mock.method(performance, 'now', () => now() + clockAdvance);
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  let calls = 0;
  const { start } = await production(t, { fetchSiteverify: async () => {
    if (++calls === 2) entered.resolve();
    if (calls <= 2) await gate.promise;
    return Response.json(verified);
  } });
  const one = start('one');
  const two = start('two');
  await entered.promise;
  assert.equal((await start('one')).status, 403);
  const busy = await start('three');
  assert.equal(busy.status, 429);
  assert.deepEqual(busy.body, { error: 'verification_busy' });
  gate.resolve();
  assert.deepEqual((await Promise.all([one, two])).map(res => res.status), [200, 200]);
  for (let i = 3; i <= 12; i++) assert.equal((await start(`session-${i}`)).status, 200);
  assert.deepEqual((await start('rate-rejected')).body, { error: 'verification_rate_limit' });
  clockAdvance += 60_001;
  for (let i = 13; i <= 32; i++) {
    if (i === 25) clockAdvance += 60_001;
    assert.equal((await start(`session-${i}`)).status, 200);
  }
  const full = await start('capacity-rejected');
  assert.equal(full.status, 429);
  assert.deepEqual(full.body, { error: 'session_limit' });
  assert.equal(calls, 32);
});

test('bounds total ingress and rejects excess preflights with an explicit cooldown', async t => {
  const { call } = await production(t);
  for (let i = 0; i < 120; i++) assert.equal((await call('/')).status, 404);
  const limited = await call('/v1/chat', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST' } });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers['retry-after'], '60');
  assert.deepEqual(limited.body, { error: 'ingress_rate_limit' });
});

test('deduplicates concurrent and cached requests, caps followers, and retries failures with the same payload', async t => {
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const inputs = [];
  const { token, chat } = await production(t, { askModel: async (input, history) => {
    inputs.push([input.message, history.length]);
    if (inputs.length === 1) {
      entered.resolve();
      await gate.promise;
    }
    if (inputs.length === 2) throw new DOMException('deadline', 'TimeoutError');
    return answer;
  } });
  const one = await token('browser-one');
  const two = await token('browser-two');
  const first = chat(one, 'same-id');
  await entered.promise;
  assert.deepEqual((await chat(two, 'other-id')).body, { error: 'model_busy' });
  assert.deepEqual((await chat(one, 'same-id', 'Different payload')).body, { error: 'request_id_conflict' });
  const followers = Array.from({ length: 24 }, () => chat(one, 'same-id'));
  const saturated = await Promise.race(followers);
  assert.equal(saturated.status, 429);
  assert.deepEqual(saturated.body, { error: 'service_busy' });
  gate.resolve();
  const results = await Promise.all([first, ...followers]);
  assert.equal(results.filter(res => res.status === 200).length, 24);
  for (const res of results.filter(res => res.status === 200)) assert.deepEqual(res.body, answer);
  assert.deepEqual((await chat(one, 'same-id')).body, answer);
  assert.equal(inputs.length, 1);
  assert.deepEqual((await chat(one, 'retry-id', 'Follow-up?')).body, { error: 'model_timed_out' });
  assert.deepEqual((await chat(one, 'retry-id', 'Change on retry?')).body, { error: 'request_id_conflict' });
  assert.deepEqual((await chat(one, 'retry-id', 'Follow-up?')).body, answer);
  assert.deepEqual(inputs, [['Does Vawn use React?', 0], ['Follow-up?', 1], ['Follow-up?', 1]]);
});

test('caps fresh model attempts per session and across verified sessions', async t => {
  let calls = 0;
  const { token, chat } = await production(t, { askModel: async () => {
    calls++;
    return answer;
  } });
  const one = await token('browser-one');
  const two = await token('browser-two');
  const three = await token('browser-three');
  for (let i = 0; i < 8; i++) assert.equal((await chat(one, `${i}`)).status, 200);
  assert.deepEqual((await chat(one, 'exhausted')).body, { error: 'request_limit' });
  assert.deepEqual((await chat(one, '0')).body, answer);
  for (let i = 0; i < 4; i++) assert.equal((await chat(two, `${i}`)).status, 200);
  const limited = await chat(three, 'exhausted');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers['retry-after'], '300');
  assert.deepEqual(limited.body, { error: 'model_rate_limit' });
  assert.equal(calls, 12);
});

const openAIConfig = { OPENAI_API_KEY: fixtureApiKey };
const openAIReply = part => Response.json({ status: 'completed', output: [
  { type: 'message', role: 'assistant', status: 'completed', content: [part] },
] });

test('OpenAI configuration fails closed without a key', () => {
  for (const OPENAI_API_KEY of [undefined, '', ' Bearer invalid', 'local-preview']) {
    assert.throws(() => createProductionServer({ ...env, ...openAIConfig, OPENAI_API_KEY }), /OPENAI_API_KEY/);
  }
  assert.throws(() => readServerConfig({}), /OPENAI_API_KEY/);
});

test('verified chat sends a bounded, stateless OpenAI request and validates the grounded answer', async t => {
  const requests = [];
  const { chat, token } = await production(t, { overrides: openAIConfig, fetchOpenAI: async (url, init) => {
    requests.push({ url, init, payload: JSON.parse(init.body) });
    return openAIReply({ type: 'output_text', text: JSON.stringify({
      kind: 'answer', title: answer.title, sentences: [{ text: answer.text, factIds: ['skills-1'] }],
    }) });
  } });
  assert.equal((await chat('no-session', 'first')).status, 401);
  const session = await token('verified-fixture');
  assert.deepEqual((await chat(session, 'first')).body, answer);
  assert.deepEqual((await chat(session, 'first')).body, answer);
  assert.deepEqual((await chat(session, 'second', 'Can you tell me more?')).body, answer);
  assert.equal(requests.length, 2);
  for (const { url, init, payload } of requests) {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.Authorization, `Bearer ${openAIConfig.OPENAI_API_KEY}`);
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(payload.model, 'gpt-6-luna');
    assert.equal(payload.store, false);
    assert.equal(payload.max_output_tokens, 512);
    assert.deepEqual(payload.reasoning, { effort: 'none' });
    assert.equal(payload.text.format.strict, true);
    assert.equal(payload.tools, undefined);
    for (const secret of [session, env.TURNSTILE_SECRET_KEY, 'verified-fixture', openAIConfig.OPENAI_API_KEY]) {
      assert.ok(!init.body.includes(secret));
    }
  }
  assert.deepEqual(JSON.parse(requests[0].payload.input).previousTurns, []);
  assert.deepEqual(JSON.parse(requests[1].payload.input).previousTurns, [{ question: 'Does Vawn use React?', answer: answer.text }]);
});

test('OpenAI failures, refusals and ungrounded replies never expose the provider payload or switch models', async t => {
  const outcomes = [
    Response.json({ error: 'private upstream detail' }, { status: 429 }),
    Response.json({ status: 'incomplete', output: [] }),
    openAIReply({ type: 'refusal', refusal: 'private upstream detail' }),
    openAIReply({ type: 'output_text', text: '{"kind":"answer","title":"Invented","sentences":[{"text":"Invented fact.","factIds":["missing-1"]}]}' }),
  ];
  const { chat, token } = await production(t, { overrides: openAIConfig, fetchOpenAI: async () => outcomes.shift() });
  const session = await token('verified-fixture');
  for (let i = 0; i < 4; i++) {
    const response = await chat(session, `request-${i}`);
    assert.equal(response.status, 503);
    assert.deepEqual(response.body, { error: 'model_unavailable' });
  }
  assert.equal(outcomes.length, 0);
});

test('production route answers through the live OpenAI API', {
  skip: process.env.ASK_VAWN_TEST_OPENAI !== '1', timeout: 35_000,
}, async t => {
  const { token, chat } = await production(t, { overrides: { ...openAIConfig, OPENAI_API_KEY: process.env.OPENAI_API_KEY } });
  const session = await token('verified-fixture');
  const res = await chat(session, 'real-openai', 'Does Vawn work with React Native?');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.kind, 'answer');
  assert.match(res.body.text, /React Native/i);
  assert.ok(res.body.sourceIds.some(id => ['skills', 'about'].includes(id)));

  const detailed = await chat(session, 'real-openai-detail', 'In one sentence of at least 16 words, explain how Vawn’s portfolio navigation is laid out on desktop and how visitors move between chapters.');
  assert.equal(detailed.status, 200, JSON.stringify(detailed.body));
  assert.equal(detailed.body.kind, 'answer');
  assert.ok(detailed.body.text.split('\n\n').some(sentence => sentence.trim().split(/\s+/u).length > 15), detailed.body.text);
  assert.ok(detailed.body.sourceIds.includes('portfolio'));
  t.diagnostic(`Detailed OpenAI reply: ${detailed.body.text}`);
});
