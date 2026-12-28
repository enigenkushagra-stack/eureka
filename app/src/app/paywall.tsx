import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/lib/api';
import { DEV_PRO, PRIVACY_URL, TERMS_URL } from '@/lib/config';
import { useProject } from '@/lib/project';
import { buy, loadTiers, restore, untilPaid, type Tier } from '@/lib/purchases';
import { daysLeft } from '@/lib/words';
import { Primary, Quiet, Screen, T, Waiting, color, face } from '@/ui/kit';

const web = Platform.OS === 'web';

export default function Paywall() {
  const router = useRouter();
  const { paid } = useLocalSearchParams<{ paid?: string }>();
  const { me, projects, error, refresh } = useProject();
  const [tiers, setTiers] = useState<Tier[] | null>(null);
  const [picked, setPicked] = useState<Tier['id']>('annual');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    loadTiers().then((found) => {
      setTiers(found);
      if (found.length && !found.some((t) => t.id === 'annual')) setPicked(found[0].id);
    }, () => setTiers([]));
  }, []);
  // Back from the payment page: the server hears from Stripe within a few seconds.
  useEffect(() => {
    if (!paid) return;
    setNote('Confirming your payment.');
    untilPaid().then(async (ok) => {
      await refresh();
      setNote(ok ? null : 'Your payment is still being confirmed. Your access will turn on soon.');
    }, () => setNote('Could not confirm the payment yet. Reload this page in a minute.'));
  }, [paid, refresh]);
  if (!me) return <Waiting error={error} retry={refresh} />;
  const tier = tiers?.find((t) => t.id === picked);
  // Someone with nothing connected yet goes to connect it; others return to their issues.
  const onward = () => router.navigate(projects?.some((p) => !p.example) ? '/issues' : '/projects');

  async function run(work: () => Promise<string | null>) {
    setBusy(true);
    setNote(null);
    try {
      const message = await work();
      await refresh();
      if (message) setNote(message);
      else onward();
    } catch (e) {
      setNote((e as Error).message || 'The purchase did not go through. You were not charged.');
    } finally {
      setBusy(false);
    }
  }
  const trial = () => run(async () => { await api('POST', '/trial'); return null; });
  const purchase = () => run(async () => {
    const done = await buy(tier!);
    if (done === 'cancelled') return 'Nothing was charged.';
    if (done === 'leaving') return 'Opening the payment page.';
    return done === 'pending' ? 'Paid. Your access will turn on in a minute.' : null;
  });

  if (me.paid) {
    return (
      <Screen stacked footer={<Primary label="Go to my apps" onPress={onward} />}>
        <T kind="title" style={{ fontFamily: face.display }}>You have Eureka Pro.</T>
        <T>Everything is open: 25 apps, 50 watched sites and 50 watched jobs.</T>
      </Screen>
    );
  }
  const fresh = !me.trialUntil;
  return (
    <Screen stacked footer={
      <>
        {note ? <T accessibilityLiveRegion="polite">{note}</T> : null}
        {fresh ? <Primary label="Start 14-day free trial" busy={busy} onPress={trial} /> : tier ? <Primary label={`Continue for ${tier.price}`} busy={busy} onPress={purchase} /> : null}
        {fresh && tier ? <Quiet label={`Skip the trial, pay ${tier.price}`} onPress={purchase} /> : null}
        <View style={s.links}>
          {web ? null : <Quiet label="Restore" onPress={() => run(async () => ((await restore()) ? null : 'No earlier purchase found.'))} />}
          <Quiet label="Terms" onPress={() => Linking.openURL(TERMS_URL)} />
          <Quiet label="Privacy" onPress={() => Linking.openURL(PRIVACY_URL)} />
        </View>
      </>
    }>
      <T kind="title" style={{ fontFamily: face.display }}>{fresh ? 'Try all of it, free.' : me.pro ? `${daysLeft(me.trialUntil!)} left to try.` : 'Your free trial has ended.'}</T>
      <T style={{ maxWidth: 620 }}>{fresh ? 'No card needed. After 14 days, recording stops until you choose a plan. You are never charged by surprise.' : 'A plan covers 25 apps, 50 watched sites and 50 watched jobs. Detailed records are deleted after 90 days.'}</T>
      <View accessibilityRole="radiogroup" style={{ gap: 12, maxWidth: 620 }}>
        {tiers === null ? <T dim>Loading prices</T> : null}
        {tiers?.length === 0 ? <T>Plans are not available in this build.</T> : null}
        {tiers?.map((t) => {
          const on = t.id === picked;
          const ink = on ? { color: color.black } : undefined;
          return (
            <Pressable key={t.id} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setPicked(t.id)} style={[s.tier, on && s.on]}>
              <View style={{ flex: 1 }}>
                <T kind="strong" style={ink}>{t.name}{t.id === 'annual' ? ', recommended' : ''}</T>
                <T style={ink} dim={!on}>{t.note}</T>
              </View>
              <T kind="title" style={[{ fontSize: 28, lineHeight: 32, letterSpacing: -0.8 }, ink]}>{t.price}</T>
            </Pressable>
          );
        })}
      </View>
      <T dim>{DEV_PRO ? 'Test prices. Nothing is charged in this build.' : 'Monthly and yearly plans renew until you cancel. Forever is a single payment.'}</T>
    </Screen>
  );
}
const s = StyleSheet.create({
  tier: { minHeight: 80, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 16, borderWidth: 2, borderRadius: 16, borderColor: color.line },
  on: { backgroundColor: color.lime, borderColor: color.lime },
  links: { flexDirection: 'row', gap: 24 },
});
