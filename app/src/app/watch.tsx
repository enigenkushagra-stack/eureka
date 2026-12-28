import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { every } from '@/lib/words';
import { Choice, Field, Primary, Quiet, Screen, T } from '@/ui/kit';

const short = (m: number) => (m % 1440 === 0 ? `${m / 1440} d` : m % 60 === 0 ? `${m / 60} h` : `${m} min`);
const options = (list: number[]) => list.map((value) => ({ value, label: short(value) }));

export default function Watch() {
  const params = useLocalSearchParams<{ url?: string }>();
  const router = useRouter();
  const [kind, setKind] = useState<'uptime' | 'cron'>('uptime');
  const [url, setUrl] = useState(params.url ?? '');
  const [name, setName] = useState('');
  const [everyMin, setEvery] = useState(5);
  const [failAfter, setFail] = useState(3);
  const [marginMin, setMargin] = useState(5);
  const [maxRunMin, setMax] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const site = kind === 'uptime';

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const made = await api<{ key: string }>('POST', '/monitors', site ? { kind, url, everyMin, failAfter } : { kind, name, everyMin, marginMin, maxRunMin });
      if (site) router.replace('/monitors');
      else setKey(made.key);
    } catch (e) {
      if (e instanceof ApiError && e.upgrade) router.push('/paywall');
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (key) {
    const line = `curl -fsS -X POST -d '{"status":"ok"}' ${API_URL}/ingest/${key}/checkin`;
    return (
      <Screen stacked footer={<><Primary label="Copy the line" onPress={() => void Clipboard.setStringAsync(line)} /><Quiet label="Done" onPress={() => router.replace('/monitors')} /></>}>
        <T kind="title">Add this to the end of your job.</T>
        <T selectable>{line}</T>
        <T dim>{`We expect it ${every(everyMin).toLowerCase()}. To catch runs that take too long, send "in_progress" when the job starts.`}</T>
      </Screen>
    );
  }
  return (
    <Screen stacked footer={<>{error ? <T accessibilityLiveRegion="polite">{error}</T> : null}<Primary label="Start watching" busy={busy} onPress={save} /></>}>
      <T kind="title">What should we watch?</T>
      <Choice label="Type" value={kind} onChange={(k) => { setKind(k); setEvery(k === 'uptime' ? 5 : 60); }} options={[{ value: 'uptime', label: 'A site' }, { value: 'cron', label: 'A scheduled job' }]} />
      {site
        ? <Field label="Web address" value={url} onChangeText={setUrl} placeholder="yoursite.com" autoCapitalize="none" keyboardType="url" />
        : <Field label="Job name" value={name} onChangeText={setName} placeholder="Nightly backup" maxLength={80} />}
      <Choice label={site ? 'Check every' : 'It runs every'} value={everyMin} onChange={setEvery} options={options(site ? [1, 5, 10, 20, 30, 60] : [5, 15, 60, 360, 1440, 10080])} />
      {site
        ? <Choice label="Tell me after" value={failAfter} onChange={setFail} options={[{ value: 1, label: '1 failure' }, { value: 3, label: '3 in a row' }, { value: 5, label: '5 in a row' }]} />
        : <>
            <Choice label="Allowed to be late by" value={marginMin} onChange={setMargin} options={options([1, 5, 15, 60])} />
            <Choice label="Too long after" value={maxRunMin} onChange={setMax} options={options([5, 30, 120, 720])} />
          </>}
    </Screen>
  );
}
