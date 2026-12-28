import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LINK_MINUTES, LINKS_PER_EMAIL, LINKS_PER_IP, cleanEmail, fromOurSite, ipGroup, linkEmail, readCookie, sessionCookie, sessionLife } from './auth.mjs';
import { runCheck } from './check.mjs';
import { DAY, HOUR, parseTarget } from './logic.mjs';
import { fillExample } from './example.mjs';
import { createMailer } from './mail.mjs';
import { PLANS, TRIAL_DAYS, createPayments } from './payments.mjs';
import { openStore } from './store.mjs';

const SDK = readFileSync(new URL('../../sdk/eureka.js', import.meta.url));
const MAX_REQUEST = 1_000_000;
const LIMITS = { uptime: 50, cron: 50, projects: 25 };
const INTERVALS = [1, 5, 10, 20, 30, 60];

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };

/** Serves the built website. Unknown paths get the app itself, which does its own routing. */
async function sendSite(webDir, pathname, res) {
  let path;
  try {
    // The front door is the landing page; every other address belongs to the app.
    path = normalize(join(webDir, pathname === '/' ? 'home/index.html' : decodeURIComponent(pathname)));
  } catch {
    path = '';
  }
  const inside = path.startsWith(webDir + sep) && !path.includes('\0');
  const file = inside && extname(path) ? path : join(webDir, 'index.html');
  const data = await readFile(file).catch(() => null);
  // A missing asset is a 404; answering with the page would hide a broken build.
  if (!data) return false;
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': pathname.startsWith('/_expo/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'same-origin',
  });
  res.end(data);
  return true;
}

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Fixed-window limiter, held in memory. */
function limiter(max, windowMs) {
  const hits = new Map();
  return (key, now) => {
    if (hits.size > 50_000) hits.clear();
    const slot = Math.floor(now / windowMs);
    const entry = hits.get(key);
    if (!entry || entry.slot !== slot) return void hits.set(key, { slot, n: 1 });
    if (++entry.n > max) throw new HttpError(429, 'Too many requests. Wait a minute and try again.');
  };
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  // Leaving the loop early must not destroy the request: the reply still has to go out on its socket.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_REQUEST) throw new HttpError(413, 'That is larger than 1 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJson(req) {
  const text = await readBody(req);
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new HttpError(400, 'The request is not a JSON object.');
  }
}

const whole = (value, min, max, fallback) => {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `Use a whole number from ${min} to ${max}.`);
  return n;
};

/** True during the device's quiet hours, in its own time zone. */
export function isQuiet(device, now) {
  const { quiet_from: from, quiet_to: to } = device;
  if (from == null || to == null || from === to) return false;
  const hour = new Date(now - device.tz_offset * 60_000).getUTCHours();
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

async function sendPush(device, { title, body, target }, now) {
  if (!device?.push_token || isQuiet(device, now)) return;
  try {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ to: device.push_token, title, body, data: { target }, sound: 'default' }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error('push failed:', error.message);
  }
}

export function createApp({ clientIpHeader = '', dbPath = ':memory:', allowPrivate = false, webhookSecret = '', clock = Date.now, devPro = false, webDir = null, stripe = {}, publicUrl = '', devOrigin = '', port = 8787, email = {} } = {}) {
  const payments = createPayments({ publicUrl, ...stripe });
  // Links use the configured address, never the request's Host header, which a stranger can choose.
  const siteUrl = publicUrl || `http://localhost:${port}`;
  const mailer = createMailer({ local: !publicUrl || /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(publicUrl), ...email });
  const ourOrigins = [new URL(siteUrl).origin, devOrigin].filter(Boolean);
  const store = openStore(dbPath, { onAlert: (device, alert, now) => void sendPush(device, alert, now) });
  const limitDevice = limiter(120, 60_000);
  const limitCheck = limiter(20, 60_000);
  const limitSignup = limiter(20, 60_000);
  const limitLinks = limiter(LINKS_PER_IP, HOUR);
  const limitVerify = limiter(30, 60_000);
  const limitIngest = limiter(1000, 60_000);
  const limitCron = limiter(6, 60_000);

  const isPaid = (device) => device.pro_until > clock();
  /** Paid, or inside the free trial. */
  const hasAccess = (device) => isPaid(device) || device.trial_until > clock();
  const needAccess = (device) => {
    if (hasAccess(device)) return;
    throw new HttpError(402, device.trial_until ? 'Your free trial has ended. Choose a plan to carry on.' : 'Start your free trial first.', 'upgrade');
  };
  // The breakdown is withheld here, not hidden in the app, so the paywall cannot be bypassed.
  const redact = (result, pro) => {
    if (pro || !result.valid) return { ...result, locked: false };
    const { timing, bytes, hardening, redirects, ...rest } = result;
    return { ...rest, locked: true };
  };

  async function route(req, url, res) {
    const now = clock();
    const parts = url.pathname.split('/').filter(Boolean);
    const [root, ...path] = parts;
    const is = (method, pattern) => {
      const want = pattern.split('/');
      return req.method === method && want.length === path.length && want.every((p, i) => p === ':' || p === path[i]);
    };
    // Only a host's own proxy can be believed here, so the header has to be named by whoever runs the server.
    const ip = (clientIpHeader && req.headers[clientIpHeader.toLowerCase()]) || req.socket.remoteAddress;

    if (root === 'health') return { ok: true };

    if (root === 'ingest' && req.method === 'POST') {
      const [key, kind] = path;
      if (kind === 'checkin') {
        const monitor = store.monitorByKey(key ?? '');
        if (!monitor) throw new HttpError(404, 'Unknown key.');
        limitCron(key, now);
        if (monitor.paused) return { accepted: false };
        const { status = 'ok' } = await readJson(req);
        if (!['in_progress', 'ok', 'error'].includes(status)) throw new HttpError(400, 'Status must be in_progress, ok or error.');
        const c = JSON.parse(monitor.config);
        store.scheduleMonitor(monitor.id, now + (c.everyMin + c.marginMin) * 60_000);
        if (status === 'in_progress') store.startRun(monitor.id, now);
        else store.recordRun(monitor.id, {
          outcome: status === 'ok' ? 'ok' : 'failed',
          ms: monitor.started_at ? now - monitor.started_at : null,
          reason: status === 'error' ? 'The job reported a failure.' : null,
        }, now);
        return { accepted: true };
      }
      const project = store.projectByKey(key ?? '');
      if (!project) throw new HttpError(404, 'Unknown key.');
      limitIngest(key, now);
      // Answering normally keeps the customer's own site free of errors about our billing.
      if (!project.example && project.access_until <= now) return { accepted: false };
      const body = await readJson(req);
      if (kind === 'event') {
        if (!body.type && !body.message) throw new HttpError(400, 'An event needs a type or a message.');
        if (body.frames !== undefined && !Array.isArray(body.frames)) throw new HttpError(400, 'frames must be a list.');
        return store.ingestEvent(project, body, now);
      }
      if (kind === 'session') {
        store.ingestSession(project, body, now);
        return { accepted: true };
      }
      if (kind === 'log') {
        if (!body.message) throw new HttpError(400, 'A log needs a message.');
        store.ingestLog(project, body, now);
        return { accepted: true };
      }
      if (kind === 'spans') {
        if (!Array.isArray(body.items)) throw new HttpError(400, 'items must be a list.');
        store.batch(() => store.ingestSpans(project, body.items, now));
        return { accepted: true };
      }
      throw new HttpError(404, 'Not found.');
    }

    if (root !== 'v1') throw new HttpError(404, 'Not found.');

    // Everything a browser session touches goes through here: the cookie counts only for our own pages.
    const cookie = readCookie(req);
    const ownPage = () => {
      if (!fromOurSite(req, ourOrigins)) throw new HttpError(403, 'Open Eureka itself to do that.');
    };
    const signIn = (deviceId, hasEmail) => {
      const life = sessionLife(hasEmail);
      res.setHeader('set-cookie', sessionCookie(req, store.startLogin(deviceId, life, now), life));
    };
    const signOut = () => {
      store.endLogin(cookie);
      res.setHeader('set-cookie', sessionCookie(req, '', 0));
    };
    if (is('POST', 'session')) {
      ownPage();
      if (cookie && store.deviceByLogin(cookie, now)) return { ok: true };
      // Browsers used before cookies existed hold a token. It is traded in once, then stops working.
      const old = (req.headers.authorization ?? '').replace(/^Bearer /, '');
      const known = old && store.deviceByToken(old);
      if (known) store.retireToken(known.id);
      else limitSignup(ip, now);
      const account = known || store.createDevice(now);
      if (!known) store.retireToken(account.id);
      signIn(account.id, !!account.email);
      return { ok: true };
    }
    if (is('POST', 'auth/link')) {
      ownPage();
      const address = cleanEmail((await readJson(req)).email);
      if (!address) throw new HttpError(422, 'That does not look like an email address.');
      if (!mailer.ready) throw new HttpError(503, 'Email sign-in is not switched on yet.');
      limitLinks(ipGroup(ip), now);
      // Counted for every address alike, so the limit says nothing about who has an account.
      if (store.linksSince(address, now - HOUR) >= LINKS_PER_EMAIL) throw new HttpError(429, 'Too many links were sent to that address. Wait an hour and try again.');
      const asker = cookie ? store.deviceByLogin(cookie, now) : null;
      const secret = store.createLink(address, asker?.id ?? null, now, LINK_MINUTES * 60_000);
      // The secret sits after the #, which browsers never send to servers or other sites.
      await mailer.send({ to: address, ...linkEmail(`${siteUrl}/signin#${secret}`) }).catch((error) => {
        console.error('sign-in email failed:', error.message);
        throw new HttpError(502, 'The email could not be sent. Try again in a minute.');
      });
      return { ok: true };
    }
    if (is('POST', 'auth/verify')) {
      ownPage();
      limitVerify(ipGroup(ip), now);
      const { token: secret } = await readJson(req);
      const browser = cookie ? store.deviceByLogin(cookie, now) : null;
      const { device: opened, problem } = store.useLink(String(secret ?? ''), browser?.id ?? null, now);
      if (problem === 'expired') throw new HttpError(410, 'This link has expired or was already used. Ask for a new one.');
      if (problem === 'elsewhere') throw new HttpError(409, 'Open this link in the browser where you asked for it, so your apps come with you.');
      if (problem === 'paid') throw new HttpError(409, 'This browser has its own paid plan, so it cannot join that account. Use a different email for this one.');
      if (cookie) store.endLogin(cookie);
      signIn(opened, true);
      return { ok: true };
    }

    if (is('POST', 'devices')) {
      limitSignup(ip, now);
      return store.createDevice(now);
    }
    if (is('GET', 'plans')) return { trialDays: TRIAL_DAYS, ready: payments.ready, plans: PLANS };
    if (is('POST', 'webhooks/stripe')) {
      const event = payments.verify(await readBody(req), req.headers['stripe-signature'], now);
      if (!event) throw new HttpError(401, 'Not allowed.');
      const change = payments.outcome(event, now);
      if (change) {
        store.setPro(change.device, change.until);
        if (change.customer) store.setCustomer(change.device, change.customer);
      }
      return { ok: true };
    }
    if (is('POST', 'webhooks/revenuecat')) {
      const given = Buffer.from(req.headers.authorization ?? '');
      const want = Buffer.from(webhookSecret);
      if (!webhookSecret || given.length !== want.length || !timingSafeEqual(given, want)) throw new HttpError(401, 'Not allowed.');
      const { event = {} } = await readJson(req);
      const grants = ['INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'NON_RENEWING_PURCHASE', 'SUBSCRIPTION_EXTENDED', 'TEMPORARY_ENTITLEMENT_GRANT'];
      if (grants.includes(event.type)) store.setPro(event.app_user_id, event.expiration_at_ms ?? now + 36500 * DAY);
      // A cancelled subscription runs to its expiry; a refunded one-off purchase has none, so it ends now.
      const refunded = event.type === 'CANCELLATION' && !event.expiration_at_ms;
      if (event.type === 'EXPIRATION' || refunded) store.setPro(event.app_user_id, 0);
      return { ok: true };
    }

    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    const device = token ? store.deviceByToken(token) : cookie && store.deviceByLogin(cookie, now);
    if (!device) throw new HttpError(401, 'Sign in again.');
    if (!token && req.method !== 'GET') ownPage();
    limitDevice(device.id, now);
    const pro = hasAccess(device);

    if (is('POST', 'auth/signout')) {
      if (!device.email) throw new HttpError(409, 'Add your email first. Without it, signing out would lose this account.');
      signOut();
      return { ok: true };
    }
    if (is('GET', 'me') && !token) {
      // A session in use keeps itself alive, at most once a day.
      const life = sessionLife(!!device.email);
      if (device.login_until - now < life - DAY) {
        store.extendLogin(cookie, now + life);
        res.setHeader('set-cookie', sessionCookie(req, cookie, life));
      }
    }
    if (is('GET', 'me')) return { id: device.id, email: device.email, pro, paid: isPaid(device), trialUntil: device.trial_until, billing: payments.ready && !!device.stripe_customer, quietFrom: device.quiet_from, quietTo: device.quiet_to, push: !!device.push_token };
    if (is('POST', 'trial')) {
      const until = now + TRIAL_DAYS * DAY;
      if (!store.startTrial(device.id, until)) throw new HttpError(409, 'You already used your free trial.');
      return { trialUntil: until };
    }
    if (is('POST', 'checkout') || is('POST', 'billing')) {
      if (!payments.ready) throw new HttpError(503, 'Payments are not switched on yet. Nothing was charged.');
      if (path[0] === 'billing') {
        if (!device.stripe_customer) throw new HttpError(404, 'There is no payment to manage.');
        return { url: await payments.portal(device.stripe_customer) };
      }
      if (isPaid(device)) throw new HttpError(409, 'You already have a plan.');
      const target = await payments.checkout(device, (await readJson(req)).plan);
      if (!target) throw new HttpError(400, 'Pick one of the plans.');
      return { url: target };
    }
    if (is('PATCH', 'me')) {
      const b = await readJson(req);
      const hour = (v) => (v == null ? null : whole(v, 0, 23));
      store.updateDevice(device.id, {
        pushToken: b.pushToken === undefined ? device.push_token : b.pushToken,
        quietFrom: b.quietFrom === undefined ? device.quiet_from : hour(b.quietFrom),
        quietTo: b.quietTo === undefined ? device.quiet_to : hour(b.quietTo),
        tzOffset: whole(b.tzOffset, -900, 900, device.tz_offset),
      });
      return { ok: true };
    }
    if (is('DELETE', 'me')) {
      store.deleteDevice(device.id);
      if (!token) signOut();
      return { ok: true };
    }
    // Lets the paid state be exercised before store keys exist. Off unless started with DEV_PRO=1.
    if (devPro && is('POST', 'dev/pro')) {
      store.setPro(device.id, (await readJson(req)).on ? now + DAY : 0);
      return { ok: true };
    }

    if (is('POST', 'checks')) {
      limitCheck(device.id, now);
      const { url: target } = await readJson(req);
      const result = await runCheck(target, { allowPrivate });
      if (!result.valid) throw new HttpError(422, result.error);
      return redact({ id: store.saveCheck(device.id, result), ...result }, pro);
    }
    if (is('GET', 'checks')) return store.checks(device.id).map((c) => redact(c, pro));
    if (is('DELETE', 'checks')) return void store.deleteChecks(device.id) ?? { ok: true };
    if (is('GET', 'checks/:')) {
      const found = store.check(device.id, Number(path[1]) || 0);
      if (!found) throw new HttpError(404, 'That check is gone.');
      return redact(found, pro);
    }

    if (is('GET', 'monitors')) return store.monitors(device.id, now);
    if (is('POST', 'monitors')) {
      const b = await readJson(req);
      if (b.kind !== 'uptime' && b.kind !== 'cron') throw new HttpError(400, 'Kind must be uptime or cron.');
      needAccess(device);
      if (store.monitors(device.id, now).filter((m) => m.kind === b.kind).length >= LIMITS[b.kind]) throw new HttpError(409, `You can have ${LIMITS[b.kind]} of these.`);
      const shared = { failAfter: whole(b.failAfter, 1, 10, b.kind === 'uptime' ? 3 : 1), passAfter: whole(b.passAfter, 1, 10, 1) };
      if (b.kind === 'uptime') {
        const parsed = parseTarget(b.url);
        if (parsed.error) throw new HttpError(422, parsed.error);
        const everyMin = whole(b.everyMin, 1, 60, 5);
        if (!INTERVALS.includes(everyMin)) throw new HttpError(400, `Pick one of ${INTERVALS.join(', ')} minutes.`);
        return store.createMonitor(device.id, 'uptime', b.name || parsed.url.hostname, { ...shared, url: parsed.url.href, everyMin, timeoutMs: whole(b.timeoutSec, 1, 60, 5) * 1000 }, now);
      }
      if (!String(b.name ?? '').trim()) throw new HttpError(422, 'Name the job first.');
      return store.createMonitor(device.id, 'cron', b.name, { ...shared, everyMin: whole(b.everyMin, 1, 525_600, 60), marginMin: whole(b.marginMin, 1, 1440, 5), maxRunMin: whole(b.maxRunMin, 1, 10_080, 30) }, now);
    }
    if (path[0] === 'monitors' && path.length === 2) {
      const monitor = store.monitorFor(device.id, path[1]);
      if (!monitor) throw new HttpError(404, 'That monitor is gone.');
      if (req.method === 'DELETE') return void store.deleteMonitor(monitor.id) ?? { ok: true };
      if (req.method === 'PATCH') return void store.pauseMonitor(monitor, !!(await readJson(req)).paused, now) ?? { ok: true };
    }

    if (is('GET', 'projects')) return store.projects(device.id);
    if (is('POST', 'projects/example')) {
      const had = store.projects(device.id).find((p) => p.example);
      if (had) return had;
      const project = store.createProject(device.id, 'Example shop', now, true);
      fillExample(store, project, now);
      return project;
    }
    if (is('POST', 'projects')) {
      const name = String((await readJson(req)).name ?? '').trim();
      if (!name) throw new HttpError(422, 'Name the app first.');
      needAccess(device);
      if (store.projects(device.id).filter((p) => !p.example).length >= LIMITS.projects) throw new HttpError(409, `You can have ${LIMITS.projects} apps.`);
      return store.createProject(device.id, name, now);
    }
    if (path[0] === 'projects' && path[1]) {
      const project = store.ownedProject(device.id, path[1]);
      if (!project) throw new HttpError(404, 'That app is gone.');
      if (is('DELETE', 'projects/:')) return void store.deleteProject(path[1]) ?? { ok: true };
      if (!project.example) needAccess(device);
      if (is('GET', 'projects/:/health')) return store.health(path[1], now);
      if (is('GET', 'projects/:/logs')) return store.logs(path[1], Object.fromEntries(url.searchParams));
      if (is('GET', 'projects/:/performance')) return store.performance(path[1], now);
      if (is('GET', 'projects/:/issues')) return store.issues(path[1], Object.fromEntries(url.searchParams), now);
    }
    if (path[0] === 'issues' && path.length === 2) {
      const issue = store.issueFor(device.id, Number(path[1]) || 0);
      if (!issue) throw new HttpError(404, 'That issue is gone.');
      if (!issue.example) needAccess(device);
      if (req.method === 'GET') return store.issueDetail(issue, now, whole(url.searchParams.get('back') ?? 0, 0, 1_000_000));
      if (req.method === 'POST') {
        if (!store.actOnIssue(issue, await readJson(req), now)) throw new HttpError(400, 'That change is not possible.');
        return { ok: true };
      }
    }
    if (is('GET', 'alerts')) return store.alerts(device.id);
    if (is('POST', 'alerts/read')) return void store.readAlerts(device.id) ?? { ok: true };
    throw new HttpError(404, 'Not found.');
  }

  const server = http.createServer(async (req, res) => {
    const reply = (status, body) => {
      // The rest of an oversized upload is thrown away, and its connection is never reused.
      if (status === 413) {
        res.setHeader('connection', 'close');
        req.resume();
      }
      res.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        // Only the local development page may use cookies from another address.
        ...(devOrigin && req.headers.origin === devOrigin ? { 'access-control-allow-origin': devOrigin, 'access-control-allow-credentials': 'true' } : { 'access-control-allow-origin': '*' }),
        'access-control-allow-headers': 'authorization, content-type',
        'access-control-allow-methods': 'GET, POST, PATCH, DELETE',
      });
      res.end(status === 204 ? undefined : JSON.stringify(body));
    };
    try {
      if (req.method === 'OPTIONS') return reply(204);
      if (req.method === 'GET' && req.url === '/sdk.js') {
        res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'public, max-age=3600' });
        return res.end(SDK);
      }
      const url = new URL(req.url, 'http://local');
      const isApi = /^\/(v1|ingest|health)(\/|$)/.test(url.pathname);
      if (webDir && !isApi && req.method === 'GET' && (await sendSite(webDir, url.pathname, res))) return;
      reply(200, await route(req, url, res));
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      reply(error.status ?? 500, { error: error.status ? error.message : 'Something broke on our side.', code: error.code });
    }
  });

  let ticking = false;
  /** One pass of the scheduler: uptime checks, missed jobs and jobs that run too long. */
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const now = clock();
      for (const m of store.overrunning(now)) {
        store.recordRun(m.id, { outcome: 'timeout', ms: now - m.started_at, reason: 'The job ran past its time limit.' }, now);
      }
      const due = store.dueMonitors(now);
      for (const m of due.filter((x) => x.kind === 'cron')) {
        const c = JSON.parse(m.config);
        store.scheduleMonitor(m.id, now + c.everyMin * 60_000);
        if (!m.started_at) store.recordRun(m.id, { outcome: 'missed', reason: 'The job did not run on time.' }, now);
      }
      const queue = due.filter((x) => x.kind === 'uptime');
      const worker = async () => {
        for (let m = queue.pop(); m; m = queue.pop()) {
          const c = JSON.parse(m.config);
          store.scheduleMonitor(m.id, now + c.everyMin * 60_000);
          const r = await runCheck(c.url, { timeoutMs: c.timeoutMs, allowPrivate });
          store.recordRun(m.id, { outcome: r.ok ? 'ok' : 'failed', ms: r.ms ?? null, reason: r.reason ?? r.error ?? null }, clock());
        }
      };
      await Promise.all(Array.from({ length: 10 }, worker));
    } finally {
      ticking = false;
    }
  }

  return { server, store, tick };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { PORT = 8787, HOST = '127.0.0.1', DB_PATH = 'eureka.db', REVENUECAT_WEBHOOK_SECRET = '', CLIENT_IP_HEADER = '', DEV_PRO, PUBLIC_URL = '', EMAIL_URL = '', DEV_ORIGIN = '', STRIPE_SECRET_KEY = '', STRIPE_WEBHOOK_SECRET = '' } = process.env;
  const webDir = fileURLToPath(new URL('../../app/dist', import.meta.url));
  const app = createApp({ clientIpHeader: CLIENT_IP_HEADER, dbPath: DB_PATH, webhookSecret: REVENUECAT_WEBHOOK_SECRET, devPro: DEV_PRO === '1', webDir, stripe: { secret: STRIPE_SECRET_KEY, webhookSecret: STRIPE_WEBHOOK_SECRET }, publicUrl: PUBLIC_URL.replace(/\/$/, ''), port: PORT, email: { url: EMAIL_URL }, devOrigin: DEV_ORIGIN });
  app.server.listen(Number(PORT), HOST, () => console.log(`Eureka server on http://${HOST}:${PORT}`));
  setInterval(() => app.tick().catch(console.error), 5_000);
  setInterval(() => app.store.prune(Date.now()), DAY / 24);
}
