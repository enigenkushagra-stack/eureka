import { isIPv6 } from 'node:net';
import { DAY } from './logic.mjs';

export const LINK_MINUTES = 15;
/** Links one address may be sent in an hour, and links one connection may ask for in an hour. */
export const LINKS_PER_EMAIL = 5;
export const LINKS_PER_IP = 20;
const COOKIE = 'eureka_session';
/** An account without an email exists only in this cookie, so it lasts as long as browsers allow. */
export const sessionLife = (hasEmail) => (hasEmail ? 30 : 400) * DAY;

/** Lower-cased address, or null when it cannot be one. */
export function cleanEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>(),;:"\\[\]]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email) ? email : null;
}

export function readCookie(req) {
  const found = (req.headers.cookie ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  return found ? found.slice(COOKIE.length + 1) : '';
}

/** Secure everywhere except plain http on this computer, where some browsers would drop the cookie. */
export function sessionCookie(req, token, life) {
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '');
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(life / 1000)}${local ? '' : '; Secure'}`;
}

/** True when a browser says the request came from one of our own pages. */
export function fromOurSite(req, allowed) {
  const { origin, host } = req.headers;
  if (!origin || !URL.canParse(origin)) return false;
  return allowed.includes(origin) || new URL(origin).host === host;
}

/** One home connection owns a whole /64 of IPv6 addresses, so limits count the /64. */
export function ipGroup(ip) {
  if (!isIPv6(ip) || ip.includes('.')) return ip;
  const [head, tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map((part) => parseInt(part, 16).toString(16)).join(':');
}

export const linkEmail = (link) => ({
  subject: 'Your Eureka sign-in link',
  text: `Open this link to sign in to Eureka:\n\n${link}\n\nIt works once and expires in ${LINK_MINUTES} minutes.\nIf you did not ask for it, ignore this email. Nobody can sign in without the link.`,
});
