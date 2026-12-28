// Pure rules. No clock, network or database access, so every rule can be tested directly.

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** Percentage of sessions (or users) without a crash. Null when there is nothing to measure. */
export function crashFree(total, crashed) {
  if (!(total > 0)) return null;
  const bad = Math.min(Math.max(crashed, 0), total);
  return (1 - bad / total) * 100;
}

/** Never round a non-perfect rate up to 100%. */
export function formatRate(rate) {
  if (rate === null) return null;
  if (rate === 100) return '100';
  return (Math.floor(rate * 100) / 100).toFixed(2);
}

const VOLATILE = [
  [/0x[0-9a-f]+/gi, '<hex>'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>'],
  [/\b[0-9a-f]{16,}\b/gi, '<hash>'],
  [/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, '<email>'],
  [/\d+(\.\d+)?/g, '<n>'],
];

export function normalizeMessage(text) {
  let out = String(text ?? '').trim();
  for (const [pattern, token] of VOLATILE) out = out.replace(pattern, token);
  return out.replace(/\s+/g, ' ').slice(0, 300);
}

/** Drops query strings, origins and build hashes: app.3f9ac21b.js and app.77e0d1c4.js are one file. */
export function normalizeFile(file) {
  return String(file ?? '')
    .replace(/[?#].*$/, '')
    .replace(/^[a-z]+:\/\/[^/]+/i, '')
    .replace(/([.-])[0-9a-f]{8,}(?=\.)/gi, '$1<hash>');
}

/** Grouping precedence: fingerprint, stack trace, exception, message. */
export function groupingKey(event) {
  const custom = Array.isArray(event.fingerprint) ? event.fingerprint.filter(Boolean).map(String) : [];
  if (custom.length && !custom.includes('{{ default }}')) return { by: 'fingerprint', key: custom.join('|') };

  const prefix = custom.length ? `${custom.filter((p) => p !== '{{ default }}').join('|')}|` : '';
  const frames = Array.isArray(event.frames) ? event.frames : [];
  const inApp = frames.filter((f) => f?.inApp !== false);
  const used = inApp.length ? inApp : frames;
  if (used.length) {
    const stack = used.map((f) => `${normalizeFile(f.file)}:${f.function ?? '?'}`).join('>');
    return { by: 'stack', key: `${prefix}${event.type ?? 'Error'}|${stack}` };
  }
  if (event.type) return { by: 'exception', key: `${prefix}${event.type}|${normalizeMessage(event.message)}` };
  return { by: 'message', key: `${prefix}${normalizeMessage(event.message)}` };
}

const PRIORITY = { fatal: 'high', error: 'high', warning: 'medium', info: 'low', debug: 'low' };
const LADDER = ['low', 'medium', 'high'];
export const initialPriority = (level) => PRIORITY[level] ?? 'high';
export const raisePriority = (p) => LADDER[Math.min(LADDER.indexOf(p) + 1, 2)];

/**
 * Hourly count above which an issue is escalating.
 * hourly: counts for the previous week, oldest first.
 */
export function escalationLimit(hourly, ageMs) {
  const max = Math.max(0, ...hourly);
  if (ageMs < 7 * DAY || !hourly.length) return Math.max(max * 10, 10);
  const avg = hourly.reduce((a, b) => a + b, 0) / hourly.length;
  if (avg === 0) return 10;
  const std = Math.sqrt(hourly.reduce((a, b) => a + (b - avg) ** 2, 0) / hourly.length);
  const spike = avg + Math.min(Math.max((avg + 5 * std) / avg, 5), 8) * avg;
  const bursty = max * Math.min(Math.max(2, 5 * Math.exp(-0.65 * (std / avg))), 5);
  return Math.max(spike, bursty);
}

/** Label for an open issue. A regression or escalation settles into "ongoing" after 7 days. */
export function issueLabel(issue, now) {
  if (issue.status !== 'open') return issue.status;
  if (issue.flag && now - issue.flagged_at < 7 * DAY) return issue.flag;
  return now - issue.first_seen < 7 * DAY ? 'new' : 'ongoing';
}

export function apdex(durations, threshold) {
  if (!durations.length) return null;
  let score = 0;
  for (const d of durations) score += d <= threshold ? 1 : d <= threshold * 4 ? 0.5 : 0;
  return score / durations.length;
}

export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

/** Speed score, 0-100: log-normal curve through 90 at `good` and 50 at `median`. */
export function speedScore(ms, good = 200, median = 800) {
  if (!(ms > 0)) return 100;
  const sigma = Math.log(median / good) / 1.2815515655446004;
  const z = Math.log(ms / median) / sigma;
  return Math.round(100 * (1 - normalCdf(z)));
}

function normalCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail =
    0.3989422804014327 * Math.exp((-z * z) / 2) *
    t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - tail : tail;
}

/** Turns whatever a person types into a URL, or explains what is wrong. */
export function parseTarget(input) {
  const text = String(input ?? '').trim();
  if (!text) return { error: 'Type a web address first.' };
  if (text.length > 2048) return { error: 'That address is too long.' };
  if (/\s/.test(text)) return { error: 'A web address has no spaces in it.' };
  const scheme = text.match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1]?.toLowerCase();
  if (scheme && scheme !== 'http' && scheme !== 'https') return { error: 'Only http and https addresses work.' };
  let url;
  try {
    url = new URL(scheme ? text : `https://${text}`);
  } catch {
    return { error: 'That does not look like a web address.' };
  }
  if (url.username || url.password) return { error: 'Remove the username and password from the address.' };
  if (!url.hostname.includes('.') && !url.hostname.startsWith('[')) {
    return { error: 'Add the ending, such as .com.' };
  }
  url.hash = '';
  return { url };
}

/** Private, loopback, link-local and reserved addresses must never be fetched for a user. */
export function isPublicAddress(ip) {
  const v4 = ip.match(/^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i);
  if (v4) {
    const [a, b, c] = v4.slice(1).map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
    if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    return true;
  }
  // Global unicast only (2000::/3), minus documentation and v4-embedding ranges.
  const first = parseInt(ip.split(':')[0] || '0', 16);
  if (first < 0x2000 || first > 0x3fff) return false;
  return !/^(2001:0?db8:|2002:|2001:0{0,4}:)/i.test(ip);
}
