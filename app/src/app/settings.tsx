import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform } from 'react-native';
import { api, eraseAccount, useApi } from '@/lib/api';
import { PRIVACY_URL, TERMS_URL } from '@/lib/config';
import { enablePush } from '@/lib/push';
import { useProject } from '@/lib/project';
import type { Me } from '@/lib/types';
import { daysLeft } from '@/lib/words';
import { Row, Screen, Section, T, Waiting } from '@/ui/kit';

const QUIET = [[null, null, 'Off'], [22, 7, '22:00 to 07:00'], [20, 8, '20:00 to 08:00'], [0, 9, '00:00 to 09:00']] as const;

export default function Settings() {
  const router = useRouter();
  const { refresh } = useProject();
  const { data, error, reload } = useApi<Me>('/me');
  const [note, setNote] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  if (!data) return <Waiting error={error} retry={reload} />;
  const at = Math.max(0, QUIET.findIndex(([from]) => from === data.quietFrom));

  const run = async (work: () => Promise<string | null | void>) => {
    try { setNote((await work()) ?? null); } catch (e) { setNote((e as Error).message); }
    await reload();
  };
  const nextQuiet = () => run(async () => {
    const [quietFrom, quietTo] = QUIET[(at + 1) % QUIET.length];
    await api('PATCH', '/me', { quietFrom, quietTo, tzOffset: new Date().getTimezoneOffset() });
  });
  const togglePush = () => run(async () => {
    if (!data.push) return enablePush();
    await api('PATCH', '/me', { pushToken: null });
  });
  // A full page load, so nothing from the account stays on screen.
  const signOut = () => run(async () => { await api('POST', '/auth/signout'); window.location.replace('/'); });
  const erase = async () => {
    if (!sure) return setSure(true);
    try {
      await eraseAccount();
      await refresh();
      router.dismissTo('/issues');
    } catch (e) { setNote((e as Error).message); }
  };
  return (
    <Screen>
      <T kind="title">Settings</T>
      {note ? <T accessibilityLiveRegion="polite">{note}</T> : null}
      {Platform.OS === 'web' ? (
        <Section label="Account">
          {data.email
            ? <Row title={data.email} detail="Sign in with this email in any browser" value="Sign out" onPress={signOut} />
            : <Row title="Only in this browser" detail="Add your email to keep this account and open it anywhere" value="Add email" onPress={() => router.push('/signin')} />}
        </Section>
      ) : null}
      <Section label="Notifications">
        <Row title="Push alerts" value={data.push ? 'On' : 'Off'} onPress={togglePush} />
        <Row title="Quiet hours" detail="Alerts still arrive in the app" value={QUIET[at][2]} onPress={nextQuiet} />
      </Section>
      <Section label="Plan">
        {data.paid
          ? <Row title="Eureka Pro" detail="25 apps, 50 sites, 50 jobs" value={data.billing ? 'Manage' : undefined} onPress={data.billing ? () => run(async () => { window.location.assign((await api<{ url: string }>('POST', '/billing')).url); }) : undefined} />
          : <Row title={data.pro ? `Free trial, ${daysLeft(data.trialUntil!)} left` : data.trialUntil ? 'Free trial ended' : 'No plan yet'} detail="The example app is always free to explore" value={data.trialUntil ? 'See plans' : 'Start free trial'} onPress={() => router.push('/paywall')} />}
      </Section>
      <Section label="Your data">
        <Row title="Detailed records" detail="Errors, visits, speed, logs, checks and alerts" value="Deleted after 90 days" />
        <Row title="Privacy" onPress={() => void Linking.openURL(PRIVACY_URL)} />
        <Row title="Terms" onPress={() => void Linking.openURL(TERMS_URL)} />
        <Row title={sure ? 'Tap again to erase everything' : 'Erase my account'} detail="Removes checks, apps and issues for good. Cancel a subscription first." onPress={erase} />
      </Section>
    </Screen>
  );
}
