import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { cleanEmail, ipGroup } from '../src/auth.mjs';
import { DAY, HOUR } from '../src/logic.mjs';
import { createMailer } from '../src/mail.mjs';
import { createApp } from '../src/server.mjs';

const MIN = 60_000;
let now = Date.UTC(2027, 0, 4, 12);
let base, app;
let connection = 1;
const outbox = [];

before(async () => {
  app = createApp({ clock: () => now, clientIpHeader: 'x-ip', webhookSecret: 'hook', email: { print: (text) => outbox.push(text) } });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => {
  app.server.closeAllConnections();
  app.server.close();
  app.store.close();
});

/** A browser: keeps its cookie and says which page a request came from. */
function browser({ ip = `10.0.0.${connection++}` } = {}) {
  const self = {
    cookie: '',
    header: '',
    async call(method, path, body, headers = {}) {
      const res = await fetch(base + path, {
        method,
        headers: { 'x-ip': ip, origin: base, ...(self.cookie && { cookie: self.cookie }), ...headers },
        body: body && JSON.stringify(body),
      });
      const set = res.headers.get('set-cookie');
      if (set) {
        self.header = set;
        self.cookie = set.includes('Max-Age=0') ? '' : set.split(';')[0];
      }
      return { status: res.status, body: await res.json() };
    },
    async open() {
      await self.call('POST', '/v1/session');
      return self;
    },
    me: async () => (await self.call('GET', '/v1/me')).body,
    async ask(email) {
      const res = await self.call('POST', '/v1/auth/link', { email });
      return { ...res, link: outbox.at(-1)?.match(/#([\w-]+)/)?.[1] };
    },
    use: (token) => self.call('POST', '/v1/auth/verify', { token }),
    async signIn(email) {
      const { link } = await self.ask(email);
      assert.equal((await self.use(link)).status, 200);
      return self;
    },
    async project(name) {
      return (await self.call('POST', '/v1/projects', { name })).body;
    },
  };
  return self;
}
const stored = (sql) => JSON.stringify(app.store.db.prepare(sql).all());

test('a link expires after 15 minutes', async () => {
  const b = await browser().open();
  const { link } = await b.ask('late@example.com');
  now += 15 * MIN;
  assert.equal((await b.use(link)).status, 410);
  assert.equal((await b.me()).email, null);
  const fresh = await b.ask('late@example.com');
  now += 15 * MIN - 1;
  assert.equal((await b.use(fresh.link)).status, 200);
  assert.equal((await b.me()).email, 'late@example.com');
});

test('a link works once, and using one cancels the others', async () => {
  const b = await browser().open();
  const first = await b.ask('once@example.com');
  const second = await b.ask('once@example.com');
  assert.equal((await b.use(second.link)).status, 200);
  const thief = await browser().open();
  assert.equal((await thief.use(second.link)).status, 410);
  assert.equal((await thief.use(first.link)).status, 410);
  assert.equal((await thief.use('made-up')).status, 410);
  assert.equal((await thief.use(undefined)).status, 410);
  assert.equal((await thief.me()).email, null);
});

test('two people opening one link at the same moment: only one gets in', async () => {
  const { link } = await browser().ask('race@example.com');
  const all = await Promise.all(Array.from({ length: 8 }, () => browser().use(link)));
  assert.equal(all.filter((r) => r.status === 200).length, 1);
});

test('one account cannot read or change another', async () => {
  const a = await browser().signIn('a@example.com');
  const b = await browser().signIn('b@example.com');
  await a.call('POST', '/v1/trial');
  await b.call('POST', '/v1/trial');
  const project = await a.project('Private shop');
  await a.call('POST', `/ingest/${project.key}/event`, { type: 'SecretError', message: 'private' });
  await a.call('POST', `/ingest/${project.key}/log`, { message: 'private' });
  const [issue] = (await a.call('GET', `/v1/projects/${project.id}/issues`)).body;
  const monitor = (await a.call('POST', '/v1/monitors', { kind: 'cron', name: 'Private job' })).body;
  const check = (await a.call('POST', '/v1/checks', { url: 'nothing.invalid' })).body;
  assert.ok(issue.id && monitor.id && check.id);

  const tries = [
    ['GET', `/v1/projects/${project.id}/issues`], ['GET', `/v1/projects/${project.id}/logs`], ['GET', `/v1/projects/${project.id}/health`],
    ['GET', `/v1/projects/${project.id}/performance`], ['DELETE', `/v1/projects/${project.id}`],
    ['GET', `/v1/issues/${issue.id}`], ['POST', `/v1/issues/${issue.id}`, { action: 'delete' }],
    ['PATCH', `/v1/monitors/${monitor.id}`, { paused: true }], ['DELETE', `/v1/monitors/${monitor.id}`], ['GET', `/v1/checks/${check.id}`],
  ];
  for (const [method, path, body] of tries) {
    const res = await b.call(method, path, body);
    assert.equal(res.status, 404, `${method} ${path}`);
    assert.ok(!JSON.stringify(res.body).includes('rivate'));
    assert.equal((await browser().call(method, path, body)).status, 401, `signed out: ${method} ${path}`);
  }
  for (const list of ['projects', 'monitors', 'checks', 'alerts']) assert.deepEqual((await b.call('GET', `/v1/${list}`)).body, [], list);
  assert.equal((await a.call('GET', `/v1/issues/${issue.id}`)).body.message, 'private', 'the owner still has it');
});

test('adding an email keeps apps, issues, trial dates and plan', async () => {
  const b = await browser().open();
  await b.call('POST', '/v1/trial');
  const project = await b.project('Mine');
  await b.call('POST', `/ingest/${project.key}/event`, { type: 'E', message: 'm' });
  const before = await b.me();
  await b.call('POST', '/v1/webhooks/revenuecat', { event: { type: 'INITIAL_PURCHASE', app_user_id: before.id, expiration_at_ms: now + 30 * DAY } }, { authorization: 'hook' });
  const oldCookie = b.cookie;
  await b.signIn('  Keep@Example.com ');
  const me = await b.me();
  assert.deepEqual([me.id, me.email, me.trialUntil, me.paid], [before.id, 'keep@example.com', before.trialUntil, true]);
  assert.equal((await b.call('GET', `/v1/projects/${project.id}/issues`)).body.length, 1);
  assert.equal((await browser().call('GET', '/v1/me', undefined, { cookie: oldCookie })).status, 401, 'the session from before signing in is ended');

  const other = await browser().signIn('keep@example.com');
  assert.equal((await other.me()).id, before.id, 'another browser opens the same account');
  assert.equal((await other.call('GET', '/v1/projects')).body[0].name, 'Mine');
  assert.equal((await b.me()).id, before.id, 'and the first stays signed in');
});

test('signing in to an existing account brings this browser\'s apps along', async () => {
  const home = await browser().signIn('join@example.com');
  await home.call('POST', '/v1/trial');
  const trial = (await home.me()).trialUntil;
  await home.call('POST', '/v1/projects/example');
  await home.project('First');
  now += 3 * DAY;
  const work = await browser().open();
  await work.call('POST', '/v1/trial');
  await work.call('POST', '/v1/projects/example');
  await work.project('Second');
  await work.signIn('join@example.com');
  assert.deepEqual((await work.call('GET', '/v1/projects')).body.map((p) => p.name).sort(), ['Example shop', 'First', 'Second']);
  assert.equal((await work.me()).trialUntil, trial, 'joining does not extend a trial');

  const paid = await browser().open();
  await paid.call('POST', '/v1/webhooks/revenuecat', { event: { type: 'INITIAL_PURCHASE', app_user_id: (await paid.me()).id, expiration_at_ms: now + DAY } }, { authorization: 'hook' });
  const { link } = await paid.ask('join@example.com');
  assert.equal((await paid.use(link)).status, 409);
  assert.equal((await paid.me()).paid, true, 'a paid account is never swallowed');
});

test('asking for a link to someone else\'s email gains nothing', async () => {
  const attacker = await browser().open();
  await attacker.call('POST', '/v1/trial');
  await attacker.project('Bait');
  const { link } = await attacker.ask('victim@example.com');
  const victim = browser();
  assert.equal((await victim.use(link)).status, 409, 'the link does not open the attacker\'s account');
  await victim.signIn('victim@example.com');
  assert.notEqual((await victim.me()).id, (await attacker.me()).id);
  assert.equal((await attacker.me()).email, null);
});

test('the answer is the same whether or not an account exists', async () => {
  await browser().signIn('known@example.com');
  const b = browser();
  const known = await b.ask('known@example.com');
  const knownMail = outbox.at(-1);
  const unknown = await b.ask('stranger@example.com');
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
  const plain = (mail) => mail.replace(/#[\w-]+/, '').replace(/to \S+@\S+/, '');
  assert.equal(plain(knownMail), plain(outbox.at(-1)));
});

test('links are limited per email and per connection', async () => {
  for (const email of ['a@example.com', 'nobody@example.com']) {
    now += HOUR + 1;
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push((await browser().ask(email)).status);
    assert.deepEqual(codes, [200, 200, 200, 200, 200, 429], email);
  }
  const b = browser({ ip: '10.9.9.9' });
  const codes = [];
  for (let i = 0; i < 21; i++) codes.push((await b.ask(`p${i}@example.com`)).status);
  assert.deepEqual([codes.filter((c) => c === 200).length, codes.at(-1)], [20, 429]);
  now += HOUR;
  assert.equal((await b.ask('p1@example.com')).status, 200);
  assert.equal(ipGroup('2001:db8:1:2:3:4:5:6'), ipGroup('2001:db8:1:2::9'));
  assert.notEqual(ipGroup('2001:db8:1:2::9'), ipGroup('2001:db8:1:3::9'));
});

test('the cookie is protected, and secrets are stored only as hashes', async () => {
  const b = browser();
  const { link } = await b.ask('hash@example.com');
  assert.ok(!stored('SELECT * FROM login_links').includes(link));
  await b.use(link);
  assert.match(b.header, /; HttpOnly; SameSite=Lax; /);
  assert.ok(!stored('SELECT * FROM logins').includes(b.cookie.split('=')[1]));
  const { headers } = await new Promise((resolve, reject) => {
    http.request(`${base}/v1/session`, { method: 'POST', headers: { host: 'eureka.example', origin: 'https://eureka.example', 'x-ip': '10.8.8.8' } }, (res) => { res.resume(); resolve(res); }).on('error', reject).end();
  });
  assert.match(headers['set-cookie'][0], /; Secure$/, 'always Secure away from this computer');
});

test('other websites cannot use someone\'s session', async () => {
  const b = await browser().signIn('csrf@example.com');
  for (const origin of ['https://evil.example', 'null', 'nonsense', '']) {
    for (const [method, path, body] of [['POST', '/v1/trial'], ['DELETE', '/v1/me'], ['POST', '/v1/auth/signout'], ['POST', '/v1/auth/verify', { token: 'x' }], ['POST', '/v1/session']]) {
      assert.equal((await b.call(method, path, body, { origin })).status, 403, `${origin} ${path}`);
    }
  }
  assert.equal((await b.me()).email, 'csrf@example.com');
});

test('signing out ends the session, and is refused when it would lose the account', async () => {
  const b = await browser().open();
  assert.equal((await b.call('POST', '/v1/auth/signout')).status, 409);
  await b.signIn('out@example.com');
  const { cookie } = b;
  assert.equal((await b.call('POST', '/v1/auth/signout')).status, 200);
  assert.equal(b.cookie, '');
  assert.equal((await browser().call('GET', '/v1/me', undefined, { cookie })).status, 401, 'a copied cookie is dead too');
});

test('sessions end when unused and stay alive when used', async () => {
  const b = await browser().signIn('idle@example.com');
  now += 20 * DAY;
  assert.equal((await b.me()).email, 'idle@example.com');
  now += 20 * DAY;
  assert.equal((await b.me()).email, 'idle@example.com');
  now += 31 * DAY;
  assert.equal((await b.call('GET', '/v1/me')).status, 401);
});

test('a browser from before cookies keeps its account, and its old token stops working', async () => {
  const old = (await browser().call('POST', '/v1/devices')).body;
  const b = browser();
  await b.call('POST', '/v1/session', undefined, { authorization: `Bearer ${old.token}` });
  assert.equal((await b.me()).id, old.id);
  assert.equal((await browser().call('GET', '/v1/me', undefined, { authorization: `Bearer ${old.token}` })).status, 401);
});

test('the demo needs no email, and erasing an account frees its address', async () => {
  const b = await browser().open();
  const demo = (await b.call('POST', '/v1/projects/example')).body;
  assert.equal((await b.call('GET', `/v1/projects/${demo.id}/issues`)).body.length, 5);
  await b.signIn('gone@example.com');
  await b.call('DELETE', '/v1/me');
  assert.ok(!stored('SELECT email FROM devices').includes('gone@') && !stored('SELECT email FROM login_links').includes('gone@'));
});

test('detailed records are deleted after 90 days', async () => {
  const b = await browser().signIn('keepdays@example.com');
  await b.call('POST', '/v1/trial');
  const { id, key } = await b.project('Old');
  await b.call('POST', `/ingest/${key}/event`, { type: 'E', message: 'm' });
  await b.call('POST', `/ingest/${key}/log`, { message: 'line' });
  const count = () => ['logs', 'events'].map((t) => app.store.db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE at = ?`).get(at).n);
  const at = now;
  app.store.prune(at + 90 * DAY);
  assert.deepEqual(count(), [1, 1], id);
  app.store.prune(at + 90 * DAY + 1);
  assert.deepEqual(count(), [0, 0]);
});

test('email goes through one setting', async () => {
  assert.equal(cleanEmail(' A@B.co '), 'a@b.co');
  for (const bad of ['', 'a', 'a@b', 'a b@c.com', 'a@b.com,c@d.com', 'a@b.com\nbcc:x@y.com', '<a@b.com>', null]) assert.equal(cleanEmail(bad), null, String(bad));
  assert.equal(createMailer({ local: false }).ready, false, 'a public site never prints links to its logs');
  assert.throws(() => createMailer({ url: 'http://:k@mail.example/?from=a@b.co', local: false }), /https/);
  assert.throws(() => createMailer({ url: 'https://mail.example/' }), /key/);
  let got;
  let status = 200;
  const service = http.createServer(async (req, res) => {
    let text = '';
    for await (const part of req) text += part;
    got = { url: req.url, auth: req.headers.authorization, ...JSON.parse(text) };
    res.writeHead(status).end('{}');
  });
  await new Promise((r) => service.listen(0, '127.0.0.1', r));
  const mailer = createMailer({ url: `http://:my%2Bkey@127.0.0.1:${service.address().port}/emails?from=Eureka%20%3Clogin@x.co%3E` });
  await mailer.send({ to: 'a@b.co', subject: 's', text: 't' });
  assert.deepEqual(got, { url: '/emails', auth: 'Bearer my+key', from: 'Eureka <login@x.co>', to: ['a@b.co'], subject: 's', text: 't' });
  status = 500;
  await assert.rejects(mailer.send({ to: 'a@b.co', subject: 's', text: 't' }), (e) => /500/.test(e.message) && !e.message.includes('a@b.co'));
  service.close();
});
