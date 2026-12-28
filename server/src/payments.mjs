import { createHmac, timingSafeEqual } from 'node:crypto';
import { DAY } from './logic.mjs';

/** Prices live here and nowhere else. The website and the app both read them from the server. */
export const TRIAL_DAYS = 14;
export const PLANS = [
  { id: 'monthly', name: 'Monthly', cents: 499, note: 'Billed every month', every: 'month' },
  { id: 'annual', name: 'Yearly', cents: 2999, note: 'Billed once a year', every: 'year' },
  { id: 'lifetime', name: 'Forever', cents: 5999, note: 'Pay once, keep it' },
];
const FOREVER = 36500 * DAY;
/** Time for a failed renewal to be retried before access stops. */
const GRACE = 3 * DAY;

/** Card payments on the website, through Stripe's own hosted pages. No card detail reaches this server. */
export function createPayments({ secret = '', webhookSecret = '', publicUrl = '', api = 'https://api.stripe.com' }) {
  const ready = !!(secret && webhookSecret && publicUrl);
  async function post(path, params) {
    const res = await fetch(`${api}/v1/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}` },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(`Stripe refused ${path}: ${body.error?.message ?? res.status}`);
    return body;
  }
  return {
    ready,
    async checkout(device, planId) {
      const plan = PLANS.find((p) => p.id === planId);
      if (!plan) return null;
      const mode = plan.every ? 'subscription' : 'payment';
      const carrier = plan.every ? 'subscription_data' : 'payment_intent_data';
      const session = await post('checkout/sessions', {
        mode,
        'line_items[0][quantity]': 1,
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': plan.cents,
        'line_items[0][price_data][product_data][name]': `Eureka Pro, ${plan.name.toLowerCase()}`,
        ...(plan.every && { 'line_items[0][price_data][recurring][interval]': plan.every }),
        'metadata[device]': device.id,
        [`${carrier}[metadata][device]`]: device.id,
        ...(device.stripe_customer ? { customer: device.stripe_customer } : mode === 'payment' && { customer_creation: 'always' }),
        success_url: `${publicUrl}/paywall?paid=1`,
        cancel_url: `${publicUrl}/paywall`,
      });
      return session.url;
    },
    /** Stripe's page for changing a card or cancelling. */
    portal: async (customer) => (await post('billing_portal/sessions', { customer, return_url: `${publicUrl}/settings` })).url,
    /** Returns the event if Stripe really signed it within the last five minutes, else null. */
    verify(raw, header, now) {
      if (!webhookSecret) return null;
      const parts = String(header ?? '').split(',').map((p) => p.split('='));
      const at = parts.find(([k]) => k === 't')?.[1];
      if (!at || !(Math.abs(now / 1000 - Number(at)) < 300)) return null;
      const want = createHmac('sha256', webhookSecret).update(`${at}.`).update(raw).digest();
      const real = parts.some(([k, v]) => {
        const given = Buffer.from(v ?? '', 'hex');
        return k === 'v1' && given.length === want.length && timingSafeEqual(given, want);
      });
      return real ? JSON.parse(raw) : null;
    },
    /** What an event changes: { device, until, customer }, or null when it changes nothing. */
    outcome({ type, data }, now) {
      const o = data?.object ?? {};
      const device = o.metadata?.device;
      if (!device) return null;
      const customer = typeof o.customer === 'string' ? o.customer : null;
      if (type === 'checkout.session.completed' && o.mode === 'payment' && o.payment_status === 'paid') return { device, customer, until: now + FOREVER };
      if (type === 'charge.refunded' && o.refunded) return { device, customer, until: 0 };
      if (type === 'customer.subscription.deleted') return { device, customer, until: 0 };
      if (type === 'customer.subscription.created' || type === 'customer.subscription.updated') {
        // Newer Stripe versions keep the period on the item, older ones on the subscription.
        const end = o.items?.data?.[0]?.current_period_end ?? o.current_period_end;
        if (['active', 'trialing', 'past_due'].includes(o.status) && end) return { device, customer, until: end * 1000 + GRACE };
        if (['canceled', 'unpaid', 'paused'].includes(o.status)) return { device, customer, until: 0 };
      }
      return null;
    },
  };
}
