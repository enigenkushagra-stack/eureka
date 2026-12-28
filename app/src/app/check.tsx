import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '@/lib/api';
import type { Check } from '@/lib/types';
import { Field, Primary, Screen, T, useWide } from '@/ui/kit';

export default function Ask() {
  const router = useRouter();
  const { versus } = useLocalSearchParams<{ versus?: string }>();
  const wide = useWide();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await api<Check>('POST', '/checks', { url });
      router.push(versus ? `/versus?a=${versus}&b=${made.id}` : `/result/${made.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen stacked
      footer={<Primary label={versus ? 'Race it' : 'Check it'} busy={busy} onPress={check} />}>
      <T kind="title" style={wide ? { fontSize: 128, lineHeight: 132, letterSpacing: -6, marginTop: 40 } : { fontSize: 56, lineHeight: 60, letterSpacing: -2 }}>{versus ? 'Who are you racing?' : 'Is it standing?'}</T>
      <View style={{ gap: 12, width: '100%', maxWidth: 720 }}>
        <Field label="Web address" value={url} onChangeText={(v) => { setUrl(v); setError(null); }} onSubmitEditing={check} placeholder="yoursite.com"
          autoCapitalize="none" keyboardType="url" inputMode="url" textContentType="URL" returnKeyType="go" autoFocus />
        <T dim={!error} accessibilityLiveRegion="polite">{error ?? 'We visit it once and tell you how it answered.'}</T>
      </View>
    </Screen>
  );
}
