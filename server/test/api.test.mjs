import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { DAY, HOUR } from '../src/logic.mjs';
import { createApp, isQuiet } from '../src/server.mjs';

let now = Date.UTC(2027, 0, 4, 12);
let base, site, siteUrl, app;
let siteStatus = 200;
const stripeCalls = [];
const MIN = 60_000;
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));

before(async () => {
  site = http.createServer((req, res) => {
    if (req.url === '/loop') return res.writeHead(302, { location: '/loop' }).end();
    if (req.url === '/hop') return res.writeHead(301, { location: '/' }).end();
    if (req.url === '/slow') return;
    if (req.url.startsWith('/v1/')) {
      let body = '';
      req.on('data', (c) => { body += c; }).on('end', () => {
        stripeCalls.push({ path: req.url, auth: req.headers.authorization, ...Object.fromEntries(new URLSearchParams(body)) });
        res.end(JSON.stringify({ url: 'https://pay.example/session' }));
      });
      return;
    }
    res.writeHead(siteStatus, { 'x-content-type-options': 'nosniff' }).end('hello');
  });
  siteUrl = await listen(site);
  const root = mkdtempSync(join(tmpdir(), 'eureka-'));
  mkdirSync(join(root, 'web'));
  writeFileSync(join(root, 'secret.txt'), 'secret');
  writeFileSync(join(root, 'web/index.html'), 'the app');
  mkdirSync(join(root, 'web/home'));
  writeFileSync(join(root, 'web/home/index.html'), 'the landing page');
  writeFileSync(join(root, 'web/a.js'), 'script');
  app = createApp({ webDir: join(root, 'web'), allowPrivate: true, webhookSecret: 'hook', stripe: { secret: 'sk', webhookSecret: 'whsec', publicUrl: 'https://eureka.example', api: siteUrl }, clock: () => now });
  base = await listen(app.server);
});
after(() => {
  site.closeAllConnections();
  site.close();
  app.server.closeAllConnections();
  app.server.close();
  app.store.close();
});

const call = async (method, path, { token, body, raw, headers } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...headers },
    body: raw ?? (body && JSON.stringify(body)),
  });
  return { status: res.status, body: await res.json() };
};
const visitor = async () => (await call('POST', '/v1/devices')).body;
/** An account inside its free trial. */
const device = async () => {
  const d = await visitor();
  await call('POST', '/v1/trial', { token: d.token });
  return d;
};
const makePro = (id, until = now + 30 * DAY) =>
  call('POST', '/v1/webhooks/revenuecat', { headers: { authorization: 'hook' }, body: { event: { type: 'INITIAL_PURCHASE', app_user_id: id, expiration_at_ms: until } } });

test('a check gives a verdict and keeps the breakdown for paid users', async () => {
  const d = await visitor();
  const free = (await call('POST', '/v1/checks', { token: d.token, body: { url: `${siteUrl}/hop` } })).body;
  assert.equal(free.ok, true);
  assert.equal(free.status, 200);
  assert.equal(free.locked, true);
  assert.equal('timing' in free, false);
  await makePro(d.id);
  const paid = (await call('GET', `/v1/checks/${free.id}`, { token: d.token })).body;
  assert.equal(paid.locked, false);
  assert.equal(paid.redirects.length, 1);
  assert.equal(paid.bytes, 5);
  assert.equal(paid.hardening.find((h) => h.key === 'x-content-type-options').present, true);
});

test('failures are explained, and bad input is rejected', async () => {
  const { token } = await device();
  const check = (url) => call('POST', '/v1/checks', { token, body: { url } });
  siteStatus = 503;
  const down = (await check(siteUrl)).body;
  siteStatus = 200;
  assert.deepEqual([down.ok, down.status, down.score], [false, 503, 0]);
  assert.equal((await check(`${siteUrl}/loop`)).body.kind, 'redirect');
  assert.equal((await check('http://127.0.0.1:1')).body.kind, 'connect');
  assert.equal((await check('')).status, 422);
  assert.equal((await call('POST', '/v1/checks', { token, raw: '{nope' })).status, 400);
  assert.equal((await call('POST', '/v1/checks', { token, raw: JSON.stringify({ url: 'x'.repeat(1_100_000) }) })).status, 413);
  const next = performance.now();
  assert.equal((await call('GET', '/v1/me', { token })).status, 200);
  assert.ok(performance.now() - next < 1000, 'an oversized upload must not stall the next request');
});

test('devices cannot see each other', async () => {
  const [a, b] = [await device(), await device()];
  const made = (await call('POST', '/v1/checks', { token: a.token, body: { url: siteUrl } })).body;
  const project = (await call('POST', '/v1/projects', { token: a.token, body: { name: 'Shop' } })).body;
  assert.equal((await call('GET', `/v1/checks/${made.id}`, { token: b.token })).status, 404);
  assert.equal((await call('GET', `/v1/projects/${project.id}/issues`, { token: b.token })).status, 404);
  assert.equal((await call('GET', '/v1/checks')).status, 401);
});

test('the purchase webhook needs its secret, and access expires', async () => {
  const d = await visitor();
  const forged = await call('POST', '/v1/webhooks/revenuecat', { body: { event: { type: 'INITIAL_PURCHASE', app_user_id: d.id } } });
  assert.equal(forged.status, 401);
  await makePro(d.id, now + 1000);
  assert.equal((await call('GET', '/v1/me', { token: d.token })).body.pro, true);
  now += 2000;
  assert.equal((await call('GET', '/v1/me', { token: d.token })).body.pro, false);
});

test('issues group, regress, archive and escalate', async () => {
  const { token } = await device();
  const { id, key } = (await call('POST', '/v1/projects', { token, body: { name: 'Shop' } })).body;
  const send = (extra = {}) => call('POST', `/ingest/${key}/event`, { body: { type: 'TypeError', message: 'x is null', user: 'u1', release: '1.0', frames: [{ file: 'cart.js', function: 'total' }], ...extra } });
  const list = async (status = 'open') => (await call('GET', `/v1/projects/${id}/issues?status=${status}`, { token })).body;
  const act = (issue, body) => call('POST', `/v1/issues/${issue}`, { token, body });

  await send({ release: '0.9' });
  now += MIN;
  await send({ user: 'u2' });
  await send({ type: 'RangeError' });
  const open = await list();
  assert.equal(open.length, 2);
  const issue = open.find((i) => i.type === 'TypeError');
  assert.deepEqual([issue.events, issue.users, issue.label, issue.priority], [2, 2, 'new', 'high']);
  assert.equal((await call('GET', `/v1/projects/${id}/issues?query=%25`, { token })).body.length, 0);

  await act(issue.id, { action: 'resolve', mode: 'release' });
  now += MIN;
  await send();
  await send({ release: '0.9' });
  assert.equal((await list('resolved')).length, 1, 'the same and older releases stay resolved');
  await send({ release: '1.1' });
  assert.equal((await list()).find((i) => i.id === issue.id).label, 'regressed');

  await act(issue.id, { action: 'archive', mode: 'events', value: 2 });
  await send();
  assert.equal((await list('archived')).length, 1);
  await send();
  assert.equal((await list('archived')).length, 0);

  await act(issue.id, { action: 'archive', mode: 'forever' });
  for (let i = 0; i < 5; i++) await send();
  assert.equal((await list('archived')).length, 1);

  await act(issue.id, { action: 'archive', mode: 'escalating' });
  now += HOUR;
  // A young issue escalates above ten times its busiest hour.
  const busiest = (await list('archived'))[0].events;
  for (let i = 0; i < busiest * 10; i++) await send();
  assert.equal((await list('archived')).length, 1, 'at the limit is not above it');
  await send();
  assert.equal((await list()).find((i) => i.id === issue.id).label, 'escalating');

  assert.equal((await act(issue.id, { action: 'archive', mode: 'events', value: -1 })).status, 400);
  assert.equal((await call('POST', `/ingest/${key}/event`, { body: {} })).status, 400);
  assert.equal((await call('POST', '/ingest/wrong/event', { body: { message: 'm' } })).status, 404);
});

test('release health', async () => {
  const { token } = await device();
  const { id, key } = (await call('POST', '/v1/projects', { token, body: { name: 'App' } })).body;
  const health = async () => (await call('GET', `/v1/projects/${id}/health`, { token })).body;
  assert.equal((await health()).sessionRate, null);
  for (let i = 0; i < 20; i++) await call('POST', `/ingest/${key}/session`, { body: { id: `s${i}`, user: `u${i % 10}`, release: i ? '2.0' : '1.0', status: i === 5 ? 'crashed' : 'healthy' } });
  await call('POST', `/ingest/${key}/session`, { body: { id: 's5', user: 'u5', release: '2.0', status: 'healthy' } });
  const h = await health();
  assert.deepEqual([h.sessions, h.sessionRate, h.userRate], [20, 95, 90]);
  assert.equal(h.releases.find((r) => r.release === '1.0').stage, 'low');
});

test('uptime opens after three failures and closes after one pass', async () => {
  const { token } = await device();
  const made = await call('POST', '/v1/monitors', { token, body: { kind: 'uptime', url: siteUrl, everyMin: 1 } });
  assert.equal(made.status, 200);
  const state = async () => (await call('GET', '/v1/monitors', { token })).body[0].state;
  const pass = async () => { await app.tick(); now += MIN; };
  await pass();
  assert.equal(await state(), 'up');
  siteStatus = 500;
  await pass(); await pass();
  assert.equal(await state(), 'up');
  await pass();
  assert.equal(await state(), 'down');
  await pass();
  siteStatus = 200;
  await pass();
  assert.equal(await state(), 'up');
  assert.equal((await call('GET', '/v1/alerts', { token })).body.length, 2, 'one alert down, one alert back');
  assert.equal((await call('POST', '/v1/monitors', { token, body: { kind: 'uptime', url: siteUrl, everyMin: 5 } })).status, 200);
});

test('cron jobs: on time, missed, too long, rate limited', async () => {
  const { token } = await device();
  const { key } = (await call('POST', '/v1/monitors', { token, body: { kind: 'cron', name: 'Backup', everyMin: 60, marginMin: 5, maxRunMin: 10 } })).body;
  const ping = (status) => call('POST', `/ingest/${key}/checkin`, { body: { status } });
  const last = async () => (await call('GET', '/v1/monitors', { token })).body[0].runs[0].outcome;
  await ping('in_progress');
  now += 2 * MIN;
  await ping('ok');
  assert.equal(await last(), 'ok');
  now += 66 * MIN;
  await app.tick();
  assert.equal(await last(), 'missed');
  await ping('in_progress');
  now += 11 * MIN;
  await app.tick();
  assert.equal(await last(), 'timeout');
  now += MIN;
  const codes = [];
  for (let i = 0; i < 7; i++) codes.push((await ping('ok')).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 200, 429]);
});

test('quiet hours wrap past midnight in local time', () => {
  const d = { quiet_from: 22, quiet_to: 7, tz_offset: -330 };
  assert.equal(isQuiet(d, Date.UTC(2027, 0, 1, 18)), true);
  assert.equal(isQuiet(d, Date.UTC(2027, 0, 1, 6)), false);
  assert.equal(isQuiet({ ...d, quiet_from: null }, 0), false);
});

test('deleting the account removes everything', async () => {
  const { token } = await device();
  await call('POST', '/v1/checks', { token, body: { url: siteUrl } });
  assert.equal((await call('DELETE', '/v1/me', { token })).status, 200);
  assert.equal((await call('GET', '/v1/checks', { token })).status, 401);
});

test('the website is served without exposing other files', async () => {
  const get = async (path) => {
    const res = await new Promise((r) => http.get(base + path, { path }, r));
    let text = '';
    for await (const chunk of res) text += chunk;
    return [res.statusCode, text];
  };
  assert.deepEqual(await get('/'), [200, 'the landing page']);
  assert.deepEqual(await get('/result/12'), [200, 'the app']);
  assert.deepEqual(await get('/a.js'), [200, 'script']);
  assert.equal((await get('/missing.js'))[0], 404);
  for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%2e%2e%2fsecret.txt', '/%', '/%00.js']) {
    assert.ok(!(await get(path))[1].includes('secret'), path);
  }
  assert.equal((await get('/v1/checks'))[0], 401);
});

test('events can be stepped through, with who they affect', async () => {
  const { token } = await device();
  const { id, key } = (await call('POST', '/v1/projects', { token, body: { name: 'Shop' } })).body;
  for (const [browser, user] of [['Chrome', 'a'], ['Chrome', 'b'], ['Chrome', 'c'], ['Safari', 'd']]) {
    await call('POST', `/ingest/${key}/event`, { body: { type: 'E', message: 'm', user, tags: { browser }, trail: [{ kind: 'click', text: user }] } });
    now += MIN;
  }
  const issue = (await call('GET', `/v1/projects/${id}/issues`, { token })).body[0];
  assert.equal(issue.hourly.reduce((a, b) => a + b, 0), 4);
  const at = async (back) => (await call('GET', `/v1/issues/${issue.id}?back=${back}`, { token })).body;
  assert.equal((await at(0)).latest.trail[0].text, 'd');
  assert.equal((await at(3)).latest.trail[0].text, 'a');
  assert.equal((await at(9)).latest, undefined);
  assert.equal((await call('GET', `/v1/issues/${issue.id}?back=-1`, { token })).status, 400);
  assert.deepEqual((await at(0)).breakdown.find((b) => b.name === 'browser').values.map((v) => [v.value, v.share]), [['Chrome', 75], ['Safari', 25]]);
  await call('POST', `/ingest/${key}/event`, { body: { type: 'E', message: 'm', tags: 'junk' } });
  assert.equal((await call('GET', `/v1/issues/${issue.id}`, { token })).status, 200);
});

test('logs and speed', async () => {
  const { token } = await device();
  const { id, key } = (await call('POST', '/v1/projects', { token, body: { name: 'Shop' } })).body;
  const get = async (path) => (await call('GET', `/v1/projects/${id}/${path}`, { token })).body;
  await call('POST', `/ingest/${key}/log`, { body: { message: 'paid 100%', level: 'error' } });
  await call('POST', `/ingest/${key}/log`, { body: { message: 'hello' } });
  assert.equal((await get('logs')).length, 2);
  assert.deepEqual((await get('logs?query=100%25')).map((l) => l.message), ['paid 100%']);
  assert.deepEqual((await get('logs?level=info')).map((l) => l.message), ['hello']);
  const items = [{ kind: 'request', name: 'GET /api/orders/81', ms: 100, ok: true }, { kind: 'request', name: 'GET /api/orders/82', ms: 3000, ok: false }, { kind: 'odd', name: 'x', ms: 1 }, { kind: 'page', name: '/', ms: -5 }, null];
  assert.equal((await call('POST', `/ingest/${key}/spans`, { body: { items } })).status, 200);
  const [only, ...rest] = await get('performance');
  assert.equal(rest.length, 0);
  assert.deepEqual([only.name, only.count, only.typical, only.slow, only.failRate, only.happy], ['GET /api/orders/:id', 2, 100, 3000, 50, 50]);
  assert.equal((await call('POST', `/ingest/${key}/spans`, { body: {} })).status, 400);
});

test('the example app is full, silent and does not use up the plan', async () => {
  const { token } = await device();
  const make = () => call('POST', '/v1/projects/example', { token });
  const project = (await make()).body;
  assert.equal((await make()).body.id, project.id);
  const issues = (await call('GET', `/v1/projects/${project.id}/issues`, { token })).body;
  assert.equal(issues.length, 5);
  assert.ok(issues.every((i) => i.last_seen <= now && i.first_seen < i.last_seen));
  const health = (await call('GET', `/v1/projects/${project.id}/health`, { token })).body;
  assert.ok(health.sessionRate > 90 && health.sessionRate < 99.9 && health.errorsToday > 0);
  assert.equal((await call('GET', '/v1/alerts', { token })).body.length, 0);
  assert.equal((await call('POST', '/v1/projects', { token, body: { name: 'Mine' } })).status, 200);
});

test('events are counted in the hour they happened', async () => {
  const { token } = await device();
  const { id, key } = (await call('POST', '/v1/projects', { token, body: { name: 'Hours' } })).body;
  const send = async (n) => { for (let i = 0; i < n; i++) await call('POST', `/ingest/${key}/event`, { body: { type: 'E', message: 'm', user: `u${i}` } }); };
  await send(8);
  now += 5 * 60 * MIN + 7 * MIN;
  await send(3);
  now += MIN;
  const [issue] = (await call('GET', `/v1/projects/${id}/issues`, { token })).body;
  const filled = (hourly) => hourly.map((n, i) => [i, n]).filter(([, n]) => n);
  assert.deepEqual(filled(issue.hourly), [[18, 8], [23, 3]]);
  assert.deepEqual(filled((await call('GET', `/v1/issues/${issue.id}`, { token })).body.hourly), [[18, 8], [23, 3]]);
  // Eight an hour is normal for this issue, so twelve is not an escalation.
  await send(9);
  assert.notEqual((await call('GET', `/v1/issues/${issue.id}`, { token })).body.label, 'escalating');
});

test('one free trial, then a plan is needed', async () => {
  const { token } = await visitor();
  const make = (name = 'Shop') => call('POST', '/v1/projects', { token, body: { name } });
  const me = async () => (await call('GET', '/v1/me', { token })).body;
  assert.equal((await make()).status, 402);
  assert.equal((await call('POST', '/v1/projects/example', { token })).status, 200, 'the demo is always open');
  assert.equal((await call('POST', '/v1/trial', { token })).status, 200);
  assert.equal((await call('POST', '/v1/trial', { token })).status, 409);
  const { id, key } = (await make()).body;
  const send = async () => (await call('POST', `/ingest/${key}/event`, { body: { type: 'E', message: 'm' } })).body;
  assert.equal((await send()).new, true);
  assert.deepEqual([(await me()).pro, (await me()).paid], [true, false]);
  const [issue] = (await call('GET', `/v1/projects/${id}/issues`, { token })).body;
  await call('POST', '/v1/monitors', { token, body: { kind: 'uptime', url: siteUrl, name: 'late' } });

  now += 14 * DAY + 1;
  assert.equal((await me()).pro, false);
  assert.deepEqual(await send(), { accepted: false });
  for (const path of [`projects/${id}/issues`, `projects/${id}/logs`, `issues/${issue.id}`]) {
    const res = await call('GET', `/v1/${path}`, { token });
    assert.deepEqual([res.status, res.body.code], [402, 'upgrade'], path);
  }
  assert.ok(!app.store.dueMonitors(now).some((m) => m.name === 'late'), 'expired accounts are not checked');
  assert.equal((await call('POST', '/v1/trial', { token })).status, 409, 'no second trial');
  const demo = (await call('GET', '/v1/projects', { token })).body.find((p) => p.example);
  assert.equal((await call('GET', `/v1/projects/${demo.id}/issues`, { token })).status, 200);
});

test('card payments: checkout, signed webhooks, cancelling', async () => {
  const { id, token } = await visitor();
  const plans = (await call('GET', '/v1/plans')).body;
  assert.deepEqual([plans.ready, plans.trialDays, plans.plans.length], [true, 14, 3]);
  assert.equal((await call('POST', '/v1/checkout', { token, body: { plan: 'nope' } })).status, 400);
  assert.equal((await call('POST', '/v1/checkout', { token, body: { plan: 'annual' } })).body.url, 'https://pay.example/session');
  const asked = stripeCalls.at(-1);
  assert.deepEqual([asked.path, asked.auth, asked.mode, asked['line_items[0][price_data][unit_amount]'], asked['subscription_data[metadata][device]']],
    ['/v1/checkout/sessions', 'Bearer sk', 'subscription', '2999', id]);

  const hook = (event, { secret = 'whsec', at = Math.floor(now / 1000) } = {}) => {
    const raw = JSON.stringify(event);
    return call('POST', '/v1/webhooks/stripe', { raw, headers: { 'stripe-signature': `t=${at},v1=${createHmac('sha256', secret).update(`${at}.${raw}`).digest('hex')}` } });
  };
  const sub = (type, status = 'active') => ({ type: `customer.subscription.${type}`, data: { object: { status, customer: 'cus_1', metadata: { device: id }, items: { data: [{ current_period_end: now / 1000 + 30 * 86400 }] } } } });
  const paid = async () => (await call('GET', '/v1/me', { token })).body.paid;
  assert.equal((await hook(sub('created'), { secret: 'wrong' })).status, 401);
  assert.equal((await hook(sub('created'), { at: now / 1000 - 3600 })).status, 401, 'old messages cannot be replayed');
  assert.equal((await call('POST', '/v1/webhooks/stripe', { raw: '{}' })).status, 401);
  assert.equal(await paid(), false);
  await hook(sub('created', 'incomplete'));
  assert.equal(await paid(), false, 'unpaid subscriptions give nothing');
  await hook(sub('created'));
  assert.equal(await paid(), true);
  assert.equal((await call('POST', '/v1/checkout', { token, body: { plan: 'annual' } })).status, 409, 'nobody pays twice');
  assert.equal((await call('POST', '/v1/billing', { token })).status, 200);
  assert.equal(stripeCalls.at(-1).customer, 'cus_1');
  await hook(sub('deleted', 'canceled'));
  assert.equal(await paid(), false);
  await hook({ type: 'checkout.session.completed', data: { object: { mode: 'payment', payment_status: 'paid', metadata: { device: id } } } });
  assert.equal(await paid(), true);
  await hook({ type: 'charge.refunded', data: { object: { refunded: true, metadata: { device: id } } } });
  assert.equal(await paid(), false);
});
