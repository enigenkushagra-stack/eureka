/**
 * Sends email through the one setting EMAIL_URL, for example
 *   https://:API_KEY@api.resend.com/emails?from=login@yoursite.com
 * It works with any service that accepts Resend's format: a bearer key and { from, to, subject, text }.
 * HTTPS is used because many hosts block ordinary SMTP email.
 * Without the setting, mail is printed to the terminal, but only while the site is on this computer.
 */
export function createMailer({ url = '', local = true, print = console.log }) {
  if (!url) {
    return { ready: local, send: async ({ to, text }) => print(`\n--- Email to ${to} ---\n${text}\n---\n`) };
  }
  const target = new URL(url);
  const from = target.searchParams.get('from');
  const key = decodeURIComponent(target.password);
  if (target.protocol !== 'https:' && !local) throw new Error('EMAIL_URL must start with https://');
  if (!from || !key) throw new Error('EMAIL_URL needs a key and a from address. See the README.');
  Object.assign(target, { username: '', password: '', search: '' });
  return {
    ready: true,
    async send({ to, subject, text }) {
      const res = await fetch(target, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'user-agent': 'Eureka/1.0' },
        body: JSON.stringify({ from, to: [to], subject, text }),
        signal: AbortSignal.timeout(10_000),
      });
      // The body may repeat the address, so only the status is reported.
      if (!res.ok) throw new Error(`The email service answered ${res.status}`);
    },
  };
}
