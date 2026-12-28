import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { api } from '@/lib/api';
import { useProject } from '@/lib/project';
import { Field, Primary, Quiet, Screen, T, face } from '@/ui/kit';

const web = Platform.OS === 'web';

/** Only reads: React may run a render more than once, so the address is cleaned in an effect. */
function readSecret() {
  if (!web || typeof window === 'undefined' || !/^#[\w-]{20,}$/.test(window.location.hash)) return null;
  return window.location.hash.slice(1);
}

export default function SignIn() {
  const { me, projects } = useProject();
  const [secret, setSecret] = useState(readSecret);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!web) return;
    // Takes the one-time secret out of the address bar, so it is not left in the browser's history.
    if (readSecret()) window.history.replaceState(window.history.state, '', window.location.pathname);
    // A link pasted into a tab that is already here changes only the part after the #. The router would
    // write that back into the address, so the page starts again instead.
    const pasted = () => { if (readSecret()) window.location.reload(); };
    window.addEventListener('hashchange', pasted);
    return () => window.removeEventListener('hashchange', pasted);
  }, []);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch (e) {
      setNote((e as Error).message);
    }
    setBusy(false);
  }
  const ask = () => run(async () => {
    await api('POST', '/auth/link', { email });
    setSent(true);
  });
  // A full page load, so nothing from the previous account stays on screen.
  const open = () => run(async () => {
    await api('POST', '/auth/verify', { token: secret });
    window.location.replace('/issues');
  });
  const again = () => { setSecret(null); setSent(false); setNote(null); };
  const brings = !me?.email && projects?.some((p) => !p.example);

  if (secret) {
    // A button, not an automatic sign-in: mail scanners open links, and would use this one up.
    return (
      <Screen stacked back={false} footer={<><Primary label="Sign in" busy={busy} onPress={open} />{note ? <Quiet label="Send a new link" onPress={again} /> : null}</>}>
        <T kind="title" style={{ fontFamily: face.display }}>One more press.</T>
        <T style={{ maxWidth: 620 }}>{brings ? 'The apps already in this browser will be in your account too.' : 'Press the button to open your account in this browser.'}</T>
        {note ? <T accessibilityLiveRegion="polite">{note}</T> : null}
      </Screen>
    );
  }
  if (sent) {
    return (
      <Screen stacked footer={<Quiet label="Use a different email" onPress={again} />}>
        <T kind="title" style={{ fontFamily: face.display }}>Check your email.</T>
        <T style={{ maxWidth: 620 }}>If {email.trim()} can receive email, a sign-in link is on its way. It works once and expires in 15 minutes.</T>
        <T dim style={{ maxWidth: 620 }}>Open it in this browser{brings ? ', so your apps come with you' : ''}. Nothing there? Look in your spam folder.</T>
      </Screen>
    );
  }
  return (
    <Screen stacked footer={<Primary label="Email me a link" busy={busy} onPress={ask} />}>
      <T kind="title" style={{ fontFamily: face.display }}>{me && !me.email && brings ? 'Add your email.' : 'Sign in.'}</T>
      <T style={{ maxWidth: 620 }}>No password needed. We email you a link that opens your account, in this browser or any other. New here? The same link makes your account.</T>
      <Field label="Email" value={email} onChangeText={(v) => { setEmail(v); setNote(null); }} onSubmitEditing={ask} placeholder="you@yoursite.com" autoCapitalize="none" autoComplete="email" inputMode="email" maxLength={254} />
      {note ? <T accessibilityLiveRegion="polite">{note}</T> : null}
    </Screen>
  );
}
