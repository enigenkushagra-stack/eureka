import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { DAY, isPublicAddress, parseTarget, speedScore } from './logic.mjs';

const MAX_REDIRECTS = 9;
const MAX_BODY = 2_000_000;
const FAILURES = {
  ENOTFOUND: ['dns', 'The domain does not resolve.'],
  ENODATA: ['dns', 'The domain has no address record.'],
  EAI_AGAIN: ['dns', 'The domain lookup failed.'],
  ECONNREFUSED: ['connect', 'The server refused the connection.'],
  ECONNRESET: ['connect', 'The server dropped the connection.'],
  EHOSTUNREACH: ['connect', 'The server cannot be reached.'],
  ENETUNREACH: ['connect', 'The server cannot be reached.'],
  ETIMEDOUT: ['timeout', 'The server took too long to answer.'],
  CERT_HAS_EXPIRED: ['tls', 'The security certificate has expired.'],
  ERR_TLS_CERT_ALTNAME_INVALID: ['tls', 'The security certificate is for a different domain.'],
  DEPTH_ZERO_SELF_SIGNED_CERT: ['tls', 'The security certificate is self-signed.'],
  SELF_SIGNED_CERT_IN_CHAIN: ['tls', 'The security certificate is self-signed.'],
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: ['tls', 'The security certificate chain is incomplete.'],
};

class CheckError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

async function resolve(hostname, allowPrivate) {
  const host = hostname.replace(/^\[|\]$/g, '');
  const found = net.isIP(host)
    ? [{ address: host, family: net.isIP(host) }]
    : await dns.lookup(host, { all: true, verbatim: false });
  // One private record is enough to refuse: otherwise a rebinding host could slip through.
  if (!allowPrivate && !found.every((a) => isPublicAddress(a.address))) {
    throw new CheckError('blocked', 'That address is on a private network.');
  }
  return found[0];
}

function request(url, address, { method, headers, body, deadline }) {
  return new Promise((done, fail) => {
    const started = performance.now();
    const secure = url.protocol === 'https:';
    const marks = {};
    const req = (secure ? https : http).request(
      url,
      {
        method,
        headers: { 'user-agent': 'EurekaCheck/1.0', accept: '*/*', ...headers },
        agent: false,
        // Connect to the address that was vetted, not to a second lookup.
        lookup: (_h, options, cb) =>
          options.all ? cb(null, [address]) : cb(null, address.address, address.family),
      },
      (res) => {
        marks.firstByte = performance.now() - started;
        const cert = secure ? res.socket.getPeerCertificate?.() : null;
        let bytes = 0;
        const finish = () => {
          clearTimeout(timer);
          done({
            status: res.statusCode,
            headers: res.headers,
            bytes,
            marks: { ...marks, total: performance.now() - started },
            certExpires: cert?.valid_to ? Date.parse(cert.valid_to) : null,
          });
        };
        res.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > MAX_BODY) {
            finish();
            req.destroy();
          }
        });
        res.on('end', finish);
        res.on('error', fail);
      },
    );
    const timer = setTimeout(
      () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })),
      Math.max(1, deadline - Date.now()),
    );
    req.on('socket', (socket) => {
      socket.once('connect', () => (marks.connect = performance.now() - started));
      socket.once('secureConnect', () => (marks.tls = performance.now() - started));
    });
    req.on('error', (error) => {
      clearTimeout(timer);
      fail(error);
    });
    if (body && ['POST', 'PUT', 'PATCH'].includes(method)) req.write(body);
    req.end();
  });
}

const HARDENING = [
  ['strict-transport-security', 'Forces a secure connection'],
  ['content-security-policy', 'Limits which scripts can run'],
  ['x-content-type-options', 'Stops file type guessing'],
  ['referrer-policy', 'Limits what other sites learn'],
];

/** Runs one real check. Always resolves; `ok: false` carries the reason. */
export async function runCheck(input, options = {}) {
  const { method = 'GET', headers = {}, body, timeoutMs = 10_000, allowPrivate = false } = options;
  const parsed = parseTarget(input);
  if (parsed.error) return { valid: false, error: parsed.error };

  const at = Date.now();
  const deadline = at + timeoutMs;
  let url = parsed.url;
  const host = url.hostname.replace(/^www\./, '');
  const hops = [];
  try {
    for (;;) {
      const lookupStart = performance.now();
      const address = await Promise.race([
        resolve(url.hostname, allowPrivate),
        new Promise((_, no) =>
          setTimeout(() => no(Object.assign(new Error(), { code: 'ETIMEDOUT' })), Math.max(1, deadline - Date.now())).unref(),
        ),
      ]);
      const dnsMs = performance.now() - lookupStart;
      const res = await request(url, address, { method, headers, body, deadline });
      const next = res.status >= 300 && res.status < 400 && res.headers.location;
      if (next) {
        hops.push({ status: res.status, url: url.href });
        if (hops.length > MAX_REDIRECTS) throw new CheckError('redirect', 'The address redirects too many times.');
        const target = new URL(res.headers.location, url);
        if (!/^https?:$/.test(target.protocol)) throw new CheckError('redirect', 'The address redirects somewhere unsafe.');
        // Custom headers may hold credentials, so they stay with the original origin.
        if (target.origin !== url.origin) for (const key of Object.keys(headers)) delete headers[key];
        url = target;
        continue;
      }
      const ok = res.status >= 200 && res.status < 300;
      const { connect = 0, tls, firstByte, total } = res.marks;
      const wait = firstByte - (tls ?? connect);
      return {
        valid: true,
        ok,
        kind: ok ? 'up' : 'status',
        reason: ok ? null : `The server answered with an error (${res.status}).`,
        host,
        url: url.href,
        at,
        status: res.status,
        ms: Math.round(dnsMs + firstByte),
        score: ok ? speedScore(dnsMs + firstByte) : 0,
        timing: {
          lookup: Math.round(dnsMs),
          connect: Math.round(connect),
          secure: tls ? Math.round(tls - connect) : 0,
          wait: Math.round(wait),
          download: Math.round(total - firstByte),
        },
        bytes: res.bytes,
        redirects: hops,
        secure: url.protocol === 'https:',
        certDays: res.certExpires ? Math.floor((res.certExpires - at) / DAY) : null,
        hardening: HARDENING.map(([key, meaning]) => ({ key, meaning, present: key in res.headers })),
      };
    }
  } catch (error) {
    const [kind, reason] =
      error instanceof CheckError
        ? [error.kind, error.message]
        : (FAILURES[error.code] ?? ['connect', 'The connection failed.']);
    if (kind === 'blocked') return { valid: false, error: reason };
    return { valid: true, ok: false, kind, reason, host, url: url.href, at, status: null, ms: null, score: 0, redirects: hops };
  }
}
