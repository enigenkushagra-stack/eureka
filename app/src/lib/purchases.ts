import { Platform } from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';
import { api } from './api';
import { DEV_PRO, REVENUECAT } from './config';
import type { Me } from './types';

export type Tier = { id: 'annual' | 'monthly' | 'lifetime'; name: string; price: string; note: string; pack?: PurchasesPackage };
const key = Platform.OS === 'ios' ? REVENUECAT.ios : Platform.OS === 'android' ? REVENUECAT.android : '';
let ready: Promise<typeof import('react-native-purchases').default> | null = null;

function store() {
  ready ??= (async () => {
    const { default: Purchases } = await import('react-native-purchases');
    // The server's id is the buyer's id, so the purchase webhook can find this device.
    const me = await api<Me>('GET', '/me');
    Purchases.configure({ apiKey: key, appUserID: me.id });
    return Purchases;
  })().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

const NOTES = { annual: 'Billed once a year', monthly: 'Billed every month', lifetime: 'Pay once, keep it' };
const NAMES = { annual: 'Yearly', monthly: 'Monthly', lifetime: 'Forever' };

type Plans = { trialDays: number; ready: boolean; plans: { id: Tier['id']; name: string; cents: number; note: string }[] };

export async function loadTiers(): Promise<Tier[]> {
  if (DEV_PRO || Platform.OS === 'web') {
    const { plans } = await api<Plans>('GET', '/plans');
    return (['annual', 'monthly', 'lifetime'] as const).flatMap((id) => plans.filter((p) => p.id === id).map((p) => ({ id, name: p.name, price: `$${(p.cents / 100).toFixed(2)}`, note: p.note })));
  }
  if (!key) return [];
  const { current } = await (await store()).getOfferings();
  return (['annual', 'monthly', 'lifetime'] as const).flatMap((id) => {
    const pack = current?.[id];
    return pack ? [{ id, name: NAMES[id], price: pack.product.priceString, note: NOTES[id], pack }] : [];
  });
}

/** Access is granted by the server when the store confirms, which can take a few seconds. */
export async function untilPaid() {
  for (let i = 0; i < 10; i++) {
    if ((await api<Me>('GET', '/me')).paid) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

export async function buy(tier: Tier): Promise<'done' | 'cancelled' | 'pending' | 'leaving'> {
  if (DEV_PRO) {
    await api('POST', '/dev/pro', { on: true });
    return 'done';
  }
  if (Platform.OS === 'web') {
    // Stripe's page takes over from here and returns to /paywall?paid=1.
    const { url } = await api<{ url: string }>('POST', '/checkout', { plan: tier.id });
    window.location.assign(url);
    return 'leaving';
  }
  if (!tier.pack) throw new Error('This plan is not available right now.');
  try {
    await (await store()).purchasePackage(tier.pack);
  } catch (error) {
    if ((error as { userCancelled?: boolean }).userCancelled) return 'cancelled';
    throw error;
  }
  return (await untilPaid()) ? 'done' : 'pending';
}

export async function restore() {
  if (DEV_PRO || !key) return false;
  const info = await (await store()).restorePurchases();
  return Object.keys(info.entitlements.active).length > 0 && untilPaid();
}
