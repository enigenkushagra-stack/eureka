import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DAY, HOUR, apdex, percentile, escalationLimit, groupingKey, initialPriority, issueLabel, raisePriority, crashFree } from './logic.mjs';

const SCHEMA = `
PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, token_hash TEXT UNIQUE, push_token TEXT, pro_until INTEGER DEFAULT 0,
  quiet_from INTEGER, quiet_to INTEGER, tz_offset INTEGER DEFAULT 0, created_at INTEGER);
CREATE TABLE IF NOT EXISTS checks (id INTEGER PRIMARY KEY, device_id TEXT REFERENCES devices ON DELETE CASCADE, at INTEGER, result TEXT);
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, device_id TEXT REFERENCES devices ON DELETE CASCADE, name TEXT, key TEXT UNIQUE, created_at INTEGER);
CREATE TABLE IF NOT EXISTS issues (id INTEGER PRIMARY KEY, project_id TEXT REFERENCES projects ON DELETE CASCADE, group_hash TEXT, grouped_by TEXT,
  type TEXT, message TEXT, culprit TEXT, level TEXT, status TEXT DEFAULT 'open', priority TEXT, priority_manual INTEGER DEFAULT 0,
  flag TEXT, flagged_at INTEGER, first_seen INTEGER, last_seen INTEGER, events INTEGER DEFAULT 0,
  archive_mode TEXT, archive_value INTEGER, archive_base_events INTEGER, archive_base_users INTEGER, resolved_release TEXT, resolved_at INTEGER,
  UNIQUE (project_id, group_hash));
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, issue_id INTEGER REFERENCES issues ON DELETE CASCADE, at INTEGER, user_id TEXT, release TEXT, environment TEXT, body TEXT);
CREATE INDEX IF NOT EXISTS events_issue ON events (issue_id, at);
CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, issue_id INTEGER REFERENCES issues ON DELETE CASCADE, at INTEGER, text TEXT);
CREATE TABLE IF NOT EXISTS sessions (id TEXT, project_id TEXT REFERENCES projects ON DELETE CASCADE, at INTEGER, user_id TEXT, release TEXT, status TEXT, PRIMARY KEY (project_id, id));
CREATE INDEX IF NOT EXISTS sessions_time ON sessions (project_id, at);
CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY, project_id TEXT REFERENCES projects ON DELETE CASCADE, at INTEGER, level TEXT, message TEXT, release TEXT);
CREATE INDEX IF NOT EXISTS logs_time ON logs (project_id, at);
CREATE TABLE IF NOT EXISTS spans (id INTEGER PRIMARY KEY, project_id TEXT REFERENCES projects ON DELETE CASCADE, at INTEGER, kind TEXT, name TEXT, ms INTEGER, ok INTEGER);
CREATE INDEX IF NOT EXISTS spans_time ON spans (project_id, at);
CREATE TABLE IF NOT EXISTS monitors (id TEXT PRIMARY KEY, device_id TEXT REFERENCES devices ON DELETE CASCADE, kind TEXT, name TEXT, key TEXT UNIQUE, config TEXT,
  state TEXT DEFAULT 'waiting', fails INTEGER DEFAULT 0, passes INTEGER DEFAULT 0, next_at INTEGER, started_at INTEGER, paused INTEGER DEFAULT 0, created_at INTEGER);
CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY, monitor_id TEXT REFERENCES monitors ON DELETE CASCADE, at INTEGER, outcome TEXT, ms INTEGER, reason TEXT);
CREATE INDEX IF NOT EXISTS runs_monitor ON runs (monitor_id, at);
CREATE TABLE IF NOT EXISTS logins (token_hash TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES devices ON DELETE CASCADE, created_at INTEGER, expires_at INTEGER);
CREATE INDEX IF NOT EXISTS logins_device ON logins (device_id);
CREATE TABLE IF NOT EXISTS login_links (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, device_id TEXT, created_at INTEGER, expires_at INTEGER, used INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS login_links_email ON login_links (email, created_at);
CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY, device_id TEXT REFERENCES devices ON DELETE CASCADE, at INTEGER, title TEXT, body TEXT, target TEXT, read INTEGER DEFAULT 0);
`;

const id = (n = 12) => randomBytes(n).toString('base64url');
const hash = (text) => createHash('sha256').update(text).digest('hex');
const clip = (value, max) => (value == null ? null : String(value).slice(0, max));
/** Detailed records older than this are deleted. The website and the app state this number too. */
export const RETENTION_DAYS = 90;
const LEVELS = ['fatal', 'error', 'warning', 'info', 'debug'];

export function openStore(path, { onAlert = () => {} } = {}) {
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  // Databases made before example apps existed lack this column.
  if (!db.prepare('PRAGMA table_info(projects)').all().some((c) => c.name === 'example')) db.exec('ALTER TABLE projects ADD COLUMN example INTEGER DEFAULT 0');
  for (const [name, kind] of [['trial_until', 'INTEGER'], ['stripe_customer', 'TEXT'], ['email', 'TEXT']]) {
    if (!db.prepare('PRAGMA table_info(devices)').all().some((c) => c.name === name)) db.exec(`ALTER TABLE devices ADD COLUMN ${name} ${kind}`);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS devices_email ON devices (email)');
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const tx = (work) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = work();
      db.exec('COMMIT');
      return out;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  function raise(deviceId, title, body, target, now) {
    run('INSERT INTO alerts (device_id, at, title, body, target) VALUES (?,?,?,?,?)', deviceId, now, title, body, target);
    onAlert(one('SELECT * FROM devices WHERE id = ?', deviceId), { title, body, target }, now);
  }

  const users = (issueId) => one('SELECT COUNT(DISTINCT user_id) n FROM events WHERE issue_id = ?', issueId).n;
  const note = (issueId, text, now) => run('INSERT INTO activity (issue_id, at, text) VALUES (?,?,?)', issueId, now, text);

  function present(issue, now) {
    return { ...issue, label: issueLabel(issue, now), users: users(issue.id) };
  }

  const store = {
    db,
    close: () => db.close(),

    createDevice(now) {
      const token = id(32);
      const device = id();
      run('INSERT INTO devices (id, token_hash, created_at) VALUES (?,?,?)', device, hash(token), now);
      return { id: device, token };
    },
    deviceByToken: (token) => one('SELECT * FROM devices WHERE token_hash = ?', hash(token)),
    setPro: (deviceId, until) => run('UPDATE devices SET pro_until = ? WHERE id = ?', until, deviceId).changes > 0,
    /** One trial for each account. Returns false when it was already used. */
    startTrial: (deviceId, until) => run('UPDATE devices SET trial_until = ? WHERE id = ? AND trial_until IS NULL', until, deviceId).changes > 0,
    setCustomer: (deviceId, customer) => run('UPDATE devices SET stripe_customer = ? WHERE id = ?', customer, deviceId),
    updateDevice(deviceId, { pushToken, quietFrom, quietTo, tzOffset }) {
      run('UPDATE devices SET push_token = ?, quiet_from = ?, quiet_to = ?, tz_offset = ? WHERE id = ?',
        clip(pushToken, 200), quietFrom ?? null, quietTo ?? null, tzOffset ?? 0, deviceId);
    },
    deleteDevice: (deviceId) => tx(() => {
      run('DELETE FROM login_links WHERE device_id = ? OR email = (SELECT email FROM devices WHERE id = ?)', deviceId, deviceId);
      run('DELETE FROM devices WHERE id = ?', deviceId);
    }),

    /** Browser sessions. Only a hash of the cookie is stored. */
    startLogin(deviceId, life, now) {
      const token = id(32);
      run('INSERT INTO logins (token_hash, device_id, created_at, expires_at) VALUES (?,?,?,?)', hash(token), deviceId, now, now + life);
      return token;
    },
    deviceByLogin: (token, now) => one('SELECT d.*, l.expires_at AS login_until FROM logins l JOIN devices d ON d.id = l.device_id WHERE l.token_hash = ? AND l.expires_at > ?', hash(token), now),
    extendLogin: (token, until) => run('UPDATE logins SET expires_at = ? WHERE token_hash = ?', until, hash(token)),
    endLogin: (token) => run('DELETE FROM logins WHERE token_hash = ?', hash(token)),
    /** Moves an account from a token that page scripts could read to a cookie they cannot. */
    retireToken: (deviceId) => run('UPDATE devices SET token_hash = NULL WHERE id = ?', deviceId),

    linksSince: (email, since) => one('SELECT COUNT(*) n FROM login_links WHERE email = ? AND created_at > ?', email, since).n,
    createLink(email, deviceId, now, life) {
      const token = id(32);
      run('INSERT INTO login_links (token_hash, email, device_id, created_at, expires_at) VALUES (?,?,?,?,?)', hash(token), email, deviceId, now, now + life);
      return token;
    },
    /**
     * Uses a link and says which account it opens. browserId is the account of the browser that opened it.
     * Whoever merely asked for the link gains nothing: only the browser holding both the link and an account can join the two.
     * Returns { device } or { problem }; a problem leaves the link unused.
     */
    useLink: (token, browserId, now) => tx(() => {
      const link = one('SELECT * FROM login_links WHERE token_hash = ? AND used = 0 AND expires_at > ?', hash(token), now);
      if (!link) return { problem: 'expired' };
      const browser = browserId ? one('SELECT * FROM devices WHERE id = ?', browserId) : null;
      const anonymous = browser && !browser.email ? browser : null;
      let account = one('SELECT * FROM devices WHERE email = ?', link.email);
      if (!account) {
        // Opening the link elsewhere would make a second, empty account and leave the real one behind.
        const asker = link.device_id && link.device_id !== browserId && one('SELECT * FROM devices WHERE id = ? AND email IS NULL', link.device_id);
        if (asker && store.holdsSomething(asker)) return { problem: 'elsewhere' };
      } else if (anonymous && anonymous.pro_until > now) {
        // A subscription keeps reporting to the account that bought it, so the two cannot be joined safely.
        return { problem: 'paid' };
      }
      run('UPDATE login_links SET used = 1 WHERE email = ?', link.email);
      if (!account) {
        account = anonymous ?? { id: store.createDevice(now).id };
        run('UPDATE devices SET email = ?, token_hash = NULL WHERE id = ?', link.email, account.id);
        run('DELETE FROM logins WHERE device_id = ?', account.id);
      } else if (anonymous) {
        store.merge(anonymous, account);
      }
      return { device: account.id };
    }),
    /** Whether losing this account would lose anything but the demo. */
    holdsSomething: (device) => !!(device.trial_until || device.pro_until || device.stripe_customer
      || one('SELECT 1 FROM projects WHERE device_id = ? AND example = 0 UNION ALL SELECT 1 FROM monitors WHERE device_id = ? LIMIT 1', device.id, device.id)),
    /** Moves everything from a browser-only account into an email account, then removes the empty one. */
    merge(from, to) {
      if (one('SELECT 1 FROM projects WHERE device_id = ? AND example = 1', to.id)) run('DELETE FROM projects WHERE device_id = ? AND example = 1', from.id);
      for (const table of ['projects', 'monitors', 'checks', 'alerts']) run(`UPDATE ${table} SET device_id = ? WHERE device_id = ?`, to.id, from.id);
      // The email account's own trial wins, so joining accounts never gives a second one.
      run('UPDATE devices SET trial_until = COALESCE(trial_until, ?), stripe_customer = COALESCE(stripe_customer, ?) WHERE id = ?', from.trial_until, from.stripe_customer, to.id);
      run('DELETE FROM devices WHERE id = ?', from.id);
    },

    saveCheck: (deviceId, result) => Number(run('INSERT INTO checks (device_id, at, result) VALUES (?,?,?)', deviceId, result.at, JSON.stringify(result)).lastInsertRowid),
    checks: (deviceId) => all('SELECT id, result FROM checks WHERE device_id = ? ORDER BY at DESC, id DESC LIMIT 100', deviceId).map((r) => ({ id: r.id, ...JSON.parse(r.result) })),
    check(deviceId, checkId) {
      const row = one('SELECT id, result FROM checks WHERE id = ? AND device_id = ?', checkId, deviceId);
      return row && { id: row.id, ...JSON.parse(row.result) };
    },
    deleteChecks: (deviceId) => run('DELETE FROM checks WHERE device_id = ?', deviceId),

    batch: tx,
    createProject(deviceId, name, now, example = false) {
      const project = { id: id(), name: clip(name, 60), key: id(18), created_at: now };
      run('INSERT INTO projects (id, device_id, name, key, created_at, example) VALUES (?,?,?,?,?,?)', project.id, deviceId, project.name, project.key, now, example ? 1 : 0);
      return { ...project, device_id: deviceId, example: example ? 1 : 0 };
    },
    projects: (deviceId) => all('SELECT id, name, key, created_at, example FROM projects WHERE device_id = ? ORDER BY created_at', deviceId),
    projectByKey: (key) => one('SELECT p.*, MAX(d.pro_until, IFNULL(d.trial_until, 0)) AS access_until FROM projects p JOIN devices d ON d.id = p.device_id WHERE p.key = ?', key),
    ownedProject: (deviceId, projectId) => one('SELECT * FROM projects WHERE id = ? AND device_id = ?', projectId, deviceId),
    deleteProject: (projectId) => run('DELETE FROM projects WHERE id = ?', projectId),

    /** Files an error under its issue and applies regression, archive and escalation rules. */
    ingestEvent: (project, event, now) => tx(() => store.fileEvent(project, event, now)),
    /** The work of ingestEvent, for callers that already hold a transaction. */
    fileEvent(project, event, now, silent = false) {
      const alert = (...args) => { if (!silent) raise(...args); };
      const group = groupingKey(event);
      const groupHash = hash(group.key);
      const level = LEVELS.includes(event.level) ? event.level : 'error';
      const release = clip(event.release, 100);
      const top = event.frames?.find((f) => f?.inApp !== false) ?? event.frames?.[0];
      let issue = one('SELECT * FROM issues WHERE project_id = ? AND group_hash = ?', project.id, groupHash);
      const isNew = !issue;
      if (isNew) {
        const { lastInsertRowid } = run(
          `INSERT INTO issues (project_id, group_hash, grouped_by, type, message, culprit, level, priority, first_seen, last_seen) VALUES (?,?,?,?,?,?,?,?,?,?)`,
          project.id, groupHash, group.by, clip(event.type ?? 'Message', 200), clip(event.message ?? '', 1000),
          top ? clip(`${top.function ?? '?'} in ${top.file ?? '?'}`, 300) : null, level, initialPriority(level), now, now);
        issue = one('SELECT * FROM issues WHERE id = ?', lastInsertRowid);
        note(issue.id, 'First seen', now);
      }
      run('INSERT INTO events (issue_id, at, user_id, release, environment, body) VALUES (?,?,?,?,?,?)',
        issue.id, now, clip(event.user, 200), release, clip(event.environment ?? 'production', 60), JSON.stringify(event));
      run('UPDATE issues SET events = events + 1, last_seen = ? WHERE id = ?', now, issue.id);
      issue.events += 1;

      const flag = (name, text) => {
        const priority = name === 'escalating' && !issue.priority_manual ? raisePriority(issue.priority) : issue.priority;
        run(`UPDATE issues SET status = 'open', flag = ?, flagged_at = ?, priority = ?, archive_mode = NULL, resolved_release = NULL WHERE id = ?`, name, now, priority, issue.id);
        note(issue.id, text, now);
        alert(project.device_id, text, `${issue.type}: ${issue.message}`, `issue:${issue.id}`, now);
      };

      if (isNew) {
        alert(project.device_id, 'New issue', `${issue.type}: ${issue.message}`, `issue:${issue.id}`, now);
      } else if (issue.status === 'resolved') {
        // Resolved for the next release: builds that existed before the fix may still report it.
        const old = issue.resolved_release && (!release || release === issue.resolved_release ||
          one('SELECT 1 FROM events e JOIN issues i ON i.id = e.issue_id WHERE i.project_id = ? AND e.release = ? AND e.at < ? LIMIT 1', project.id, release, issue.resolved_at));
        if (!old) flag('regressed', 'Came back after being resolved');
      } else if (issue.status === 'archived' && issue.archive_mode !== 'forever') {
        const { archive_mode: mode, archive_value: value } = issue;
        const reached =
          (mode === 'time' && now >= value) ||
          (mode === 'events' && issue.events - issue.archive_base_events >= value) ||
          (mode === 'users' && users(issue.id) - issue.archive_base_users >= value);
        if (reached) flag('ongoing', 'Archive condition reached');
        else if (mode === 'escalating' && store.isEscalating(issue, now)) flag('escalating', 'Escalating');
      } else if (issue.status === 'open' && issue.flag !== 'escalating' && store.isEscalating(issue, now)) {
        flag('escalating', 'Escalating');
      }
      return { issue: issue.id, new: isNew };
    },

    isEscalating(issue, now) {
      const hourStart = now - (now % HOUR);
      const rows = all('SELECT CAST((? - at - 1) / ? AS INTEGER) AS ago, COUNT(*) n FROM events WHERE issue_id = ? AND at >= ? AND at < ? GROUP BY ago',
        hourStart, HOUR, issue.id, hourStart - 7 * DAY, hourStart);
      const hourly = new Array(168).fill(0);
      for (const row of rows) hourly[167 - row.ago] = row.n;
      const current = one('SELECT COUNT(*) n FROM events WHERE issue_id = ? AND at >= ?', issue.id, hourStart).n;
      return current > escalationLimit(hourly, now - issue.first_seen);
    },

    issues(projectId, { status = 'open', sort = 'last_seen', query = '' }, now) {
      const order = { last_seen: 'last_seen DESC', first_seen: 'first_seen DESC', events: 'events DESC',
        priority: `CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, last_seen DESC` }[sort] ?? 'last_seen DESC';
      const like = `%${String(query).slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`;
      const start = now - 24 * HOUR;
      const trend = new Map();
      for (const r of all('SELECT e.issue_id AS id, CAST((e.at - ?) / ? AS INTEGER) AS slot, COUNT(*) n FROM events e JOIN issues i ON i.id = e.issue_id WHERE i.project_id = ? AND e.at > ? GROUP BY 1, 2', start, HOUR, projectId, start)) {
        if (!trend.has(r.id)) trend.set(r.id, new Array(24).fill(0));
        trend.get(r.id)[Math.min(23, r.slot)] += r.n;
      }
      return all(`SELECT * FROM issues WHERE project_id = ? AND status = ? AND (type LIKE ? ESCAPE '\\' OR message LIKE ? ESCAPE '\\' OR culprit LIKE ? ESCAPE '\\') ORDER BY ${order} LIMIT 200`,
        projectId, status, like, like, like).map((i) => ({ ...present(i, now), hourly: trend.get(i.id) ?? new Array(24).fill(0) }));
    },
    issueFor: (deviceId, issueId) => one('SELECT i.*, p.example FROM issues i JOIN projects p ON p.id = i.project_id WHERE i.id = ? AND p.device_id = ?', issueId, deviceId),
    /** back = 0 is the latest event, 1 the one before it, and so on. */
    issueDetail(issue, now, back = 0) {
      const latest = one('SELECT * FROM events WHERE issue_id = ? ORDER BY at DESC, id DESC LIMIT 1 OFFSET ?', issue.id, back);
      const stored = one('SELECT COUNT(*) n FROM events WHERE issue_id = ?', issue.id).n;
      const spread = {};
      const recent = all('SELECT release, body FROM events WHERE issue_id = ? ORDER BY at DESC, id DESC LIMIT 500', issue.id);
      for (const e of recent) {
        const tags = JSON.parse(e.body).tags;
        const facts = { ...(tags && typeof tags === 'object' ? tags : {}), release: e.release ?? undefined };
        for (const name of ['browser', 'system', 'device', 'page', 'release']) {
          if (facts[name] == null) continue;
          const value = String(facts[name]).slice(0, 80);
          (spread[name] ??= new Map()).set(value, (spread[name].get(value) ?? 0) + 1);
        }
      }
      const breakdown = Object.entries(spread).map(([name, counts]) => {
        const total = [...counts.values()].reduce((a, b) => a + b, 0);
        return { name, values: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([value, n]) => ({ value, share: (n / total) * 100 })) };
      });
      const start = now - 24 * HOUR;
      const hourly = new Array(24).fill(0);
      for (const r of all('SELECT CAST((at - ?) / ? AS INTEGER) AS slot, COUNT(*) n FROM events WHERE issue_id = ? AND at > ? GROUP BY slot', start, HOUR, issue.id, start)) {
        hourly[Math.min(23, r.slot)] += r.n;
      }
      return { ...present(issue, now), hourly, back, stored, breakdown, latest: latest && { at: latest.at, release: latest.release, environment: latest.environment, ...JSON.parse(latest.body) },
        activity: all('SELECT at, text FROM activity WHERE issue_id = ? ORDER BY at DESC, id DESC LIMIT 50', issue.id) };
    },
    actOnIssue(issue, { action, mode, value, priority, text }, now) {
      if (action === 'resolve') {
        const release = mode === 'release' ? one('SELECT release FROM events WHERE issue_id = ? ORDER BY at DESC, id DESC LIMIT 1', issue.id)?.release : null;
        run(`UPDATE issues SET status = 'resolved', flag = NULL, resolved_release = ?, resolved_at = ? WHERE id = ?`, release ?? null, now, issue.id);
        note(issue.id, release ? `Resolved after ${release}` : 'Resolved', now);
      } else if (action === 'archive') {
        const how = ['escalating', 'forever', 'time', 'events', 'users'].includes(mode) ? mode : 'escalating';
        const amount = Number(value);
        if (['time', 'events', 'users'].includes(how) && !(amount > 0)) return false;
        run(`UPDATE issues SET status = 'archived', flag = NULL, archive_mode = ?, archive_value = ?, archive_base_events = events, archive_base_users = ? WHERE id = ?`,
          how, how === 'time' ? now + amount : amount || null, users(issue.id), issue.id);
        note(issue.id, 'Archived', now);
      } else if (action === 'reopen') {
        run(`UPDATE issues SET status = 'open', archive_mode = NULL, resolved_release = NULL WHERE id = ?`, issue.id);
        note(issue.id, 'Reopened', now);
      } else if (action === 'priority' && ['low', 'medium', 'high'].includes(priority)) {
        run('UPDATE issues SET priority = ?, priority_manual = 1 WHERE id = ?', priority, issue.id);
        note(issue.id, `Priority set to ${priority}`, now);
      } else if (action === 'comment' && String(text ?? '').trim()) {
        note(issue.id, `Note: ${clip(String(text).trim(), 500)}`, now);
      } else if (action === 'delete') {
        run('DELETE FROM issues WHERE id = ?', issue.id);
      } else return false;
      return true;
    },

    ingestSession(project, s, now) {
      const status = ['healthy', 'errored', 'crashed', 'abnormal'].includes(s.status) ? s.status : 'healthy';
      // A crash is final: a late "healthy" update must not erase it.
      run(`INSERT INTO sessions (id, project_id, at, user_id, release, status) VALUES (?,?,?,?,?,?)
        ON CONFLICT (project_id, id) DO UPDATE SET status = CASE WHEN sessions.status = 'crashed' THEN 'crashed' ELSE excluded.status END`,
        clip(s.id ?? id(), 100), project.id, now, clip(s.user, 200), clip(s.release ?? 'unversioned', 100), status);
    },
    ingestLog(project, l, now) {
      run('INSERT INTO logs (project_id, at, level, message, release) VALUES (?,?,?,?,?)', project.id, now, LEVELS.includes(l.level) ? l.level : 'info', clip(l.message, 2000), clip(l.release, 100));
    },
    logs(projectId, { level = '', query = '' }) {
      const like = `%${String(query).slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`;
      return all(`SELECT id, at, level, message FROM logs WHERE project_id = ? AND (? = '' OR level = ?) AND message LIKE ? ESCAPE '\\' ORDER BY at DESC, id DESC LIMIT 200`, projectId, level, level, like);
    },
    ingestSpans(project, items, now) {
      for (const s of items.slice(0, 100)) {
        const ms = Number(s?.ms);
        if (!['page', 'request'].includes(s?.kind) || !(ms >= 0 && ms < 600_000)) continue;
        // Numbers and long codes in an address are ids: /orders/81 and /orders/82 are one place.
        const name = clip(s.name ?? '?', 200).replace(/\/(\d+|[0-9a-f-]{16,})(?=\/|$)/gi, '/:id');
        run('INSERT INTO spans (project_id, at, kind, name, ms, ok) VALUES (?,?,?,?,?,?)', project.id, now, s.kind, name, Math.round(ms), s.ok === false ? 0 : 1);
      }
    },
    performance(projectId, now, days = 7) {
      const groups = new Map();
      for (const s of all('SELECT kind, name, ms, ok FROM spans WHERE project_id = ? AND at >= ? ORDER BY at DESC LIMIT 20000', projectId, now - days * DAY)) {
        const key = `${s.kind} ${s.name}`;
        if (!groups.has(key)) groups.set(key, { kind: s.kind, name: s.name, times: [], failed: 0 });
        const g = groups.get(key);
        g.times.push(s.ms);
        g.failed += s.ok ? 0 : 1;
      }
      return [...groups.values()].map(({ times, failed, ...g }) => ({
        ...g, count: times.length, typical: percentile(times, 50), slow: percentile(times, 95),
        failRate: (failed / times.length) * 100, happy: apdex(times, g.kind === 'page' ? 2000 : 500) * 100,
      })).sort((a, b) => b.typical * b.count - a.typical * a.count).slice(0, 100);
    },
    health(projectId, now, days = 7) {
      const since = now - days * DAY;
      const measure = (where, ...args) => {
        const r = one(`SELECT COUNT(*) total, SUM(status = 'crashed') crashed, COUNT(DISTINCT user_id) users,
          COUNT(DISTINCT CASE WHEN status = 'crashed' THEN user_id END) hit FROM sessions WHERE project_id = ? AND ${where}`, projectId, ...args);
        return { sessions: r.total, crashed: r.crashed ?? 0, users: r.users, sessionRate: crashFree(r.total, r.crashed ?? 0), userRate: crashFree(r.users, r.hit) };
      };
      const recent = one('SELECT COUNT(*) n FROM sessions WHERE project_id = ? AND at >= ?', projectId, now - 6 * HOUR).n;
      const releases = all('SELECT release, MIN(at) first_at, SUM(at >= ?) recent FROM sessions WHERE project_id = ? AND at >= ? GROUP BY release ORDER BY first_at DESC LIMIT 50',
        now - 6 * HOUR, projectId, since).map((r) => {
        const share = recent ? (r.recent / recent) * 100 : 0;
        return { release: r.release, firstAt: r.first_at, share, stage: share >= 10 ? 'adopted' : 'low', ...measure('at >= ? AND release = ?', since, r.release) };
      });
      const start = now - 24 * HOUR;
      const day = one('SELECT COUNT(*) errors, COUNT(DISTINCT e.user_id) people FROM events e JOIN issues i ON i.id = e.issue_id WHERE i.project_id = ? AND e.at > ?', projectId, start);
      const open = one(`SELECT COUNT(*) n FROM issues WHERE project_id = ? AND status = 'open'`, projectId).n;
      const ever = !!one('SELECT 1 FROM issues WHERE project_id = ? UNION SELECT 1 FROM sessions WHERE project_id = ? LIMIT 1', projectId, projectId);
      return { ...measure('at >= ?', since), releases, open, ever, errorsToday: day.errors, peopleToday: day.people };
    },

    createMonitor(deviceId, kind, name, config, now) {
      const monitor = { id: id(), key: id(18) };
      const next = kind === 'uptime' ? now : now + (config.everyMin + config.marginMin) * 60_000;
      run('INSERT INTO monitors (id, device_id, kind, name, key, config, next_at, created_at) VALUES (?,?,?,?,?,?,?,?)',
        monitor.id, deviceId, kind, clip(name, 80), monitor.key, JSON.stringify(config), next, now);
      return monitor;
    },
    monitors: (deviceId, now) => all('SELECT * FROM monitors WHERE device_id = ? ORDER BY created_at', deviceId).map((m) => {
      const recent = all('SELECT at, outcome, ms, reason FROM runs WHERE monitor_id = ? ORDER BY at DESC, id DESC LIMIT 30', m.id);
      const day = one(`SELECT COUNT(*) total, SUM(outcome = 'ok') ok FROM runs WHERE monitor_id = ? AND at >= ?`, m.id, now - 30 * DAY);
      return { ...m, config: JSON.parse(m.config), runs: recent, uptime: day.total ? (day.ok / day.total) * 100 : null };
    }),
    monitorFor: (deviceId, monitorId) => one('SELECT * FROM monitors WHERE id = ? AND device_id = ?', monitorId, deviceId),
    monitorByKey: (key) => one(`SELECT * FROM monitors WHERE key = ? AND kind = 'cron'`, key),
    pauseMonitor(monitor, paused, now) {
      const c = JSON.parse(monitor.config);
      const next = monitor.kind === 'uptime' ? now : now + (c.everyMin + c.marginMin) * 60_000;
      run('UPDATE monitors SET paused = ?, next_at = ?, started_at = NULL WHERE id = ?', paused ? 1 : 0, next, monitor.id);
    },
    deleteMonitor: (monitorId) => run('DELETE FROM monitors WHERE id = ?', monitorId),
    dueMonitors: (now) => all('SELECT m.* FROM monitors m JOIN devices d ON d.id = m.device_id WHERE m.paused = 0 AND m.next_at <= ? AND MAX(d.pro_until, IFNULL(d.trial_until, 0)) > ?', now, now),
    overrunning: (now) => all('SELECT * FROM monitors WHERE paused = 0 AND started_at IS NOT NULL').filter((m) => now - m.started_at > JSON.parse(m.config).maxRunMin * 60_000),
    scheduleMonitor: (monitorId, next) => run('UPDATE monitors SET next_at = ? WHERE id = ?', next, monitorId),
    startRun: (monitorId, now) => run('UPDATE monitors SET started_at = ? WHERE id = ?', now, monitorId),

    /** Records an outcome; opens an incident after enough failures and closes it after enough passes. */
    recordRun: (monitorId, { outcome, ms = null, reason = null }, now) => tx(() => {
      const m = one('SELECT * FROM monitors WHERE id = ?', monitorId);
      if (!m) return;
      const { failAfter = 3, passAfter = 1 } = JSON.parse(m.config);
      const ok = outcome === 'ok';
      const fails = ok ? 0 : m.fails + 1;
      const passes = ok ? m.passes + 1 : 0;
      let state = m.state;
      if (ok && (state !== 'down' || passes >= passAfter)) state = 'up';
      if (!ok && fails >= failAfter) state = 'down';
      run('INSERT INTO runs (monitor_id, at, outcome, ms, reason) VALUES (?,?,?,?,?)', m.id, now, outcome, ms, reason);
      run('UPDATE monitors SET state = ?, fails = ?, passes = ?, started_at = NULL WHERE id = ?', state, fails, passes, m.id);
      if (state === 'down' && m.state !== 'down') raise(m.device_id, `${m.name} is down`, reason ?? 'It stopped responding.', `monitor:${m.id}`, now);
      if (state === 'up' && m.state === 'down') raise(m.device_id, `${m.name} is back`, 'It is responding again.', `monitor:${m.id}`, now);
    }),

    alerts: (deviceId) => all('SELECT id, at, title, body, target, read FROM alerts WHERE device_id = ? ORDER BY at DESC, id DESC LIMIT 100', deviceId),
    readAlerts: (deviceId) => run('UPDATE alerts SET read = 1 WHERE device_id = ?', deviceId),
    prune(now, days = RETENTION_DAYS) {
      run('DELETE FROM logins WHERE expires_at < ?', now);
      run('DELETE FROM login_links WHERE created_at < ?', now - DAY);
      for (const table of ['events', 'sessions', 'logs', 'spans', 'runs', 'checks', 'alerts']) run(`DELETE FROM ${table} WHERE at < ?`, now - days * DAY);
    },
  };
  return store;
}
