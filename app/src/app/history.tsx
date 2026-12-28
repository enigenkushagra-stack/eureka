import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Share, View } from 'react-native';
import { api, useApi } from '@/lib/api';
import type { Check } from '@/lib/types';
import { ago } from '@/lib/words';
import { Primary, Quiet, Row, Screen, T, Waiting } from '@/ui/kit';

const cell = (v: unknown) => {
  const text = String(v ?? '');
  // A leading =, +, - or @ would run as a formula in a spreadsheet.
  return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};
const csv = (rows: Check[]) =>
  ['time,address,up,status,milliseconds,score', ...rows.map((c) => [new Date(c.at).toISOString(), c.url, c.ok, c.status, c.ms, c.score].map(cell).join(','))].join('\n');

export default function History() {
  const router = useRouter();
  const { data, error, reload } = useApi<Check[]>('/checks');
  const [sure, setSure] = useState(false);
  if (!data) return <Waiting error={error} retry={reload} />;
  if (!data.length) return <Screen footer={<Primary label="Check a site" onPress={() => router.dismissTo('/check')} />}><T kind="title">No checks yet.</T></Screen>;
  return (
    <Screen right={<Quiet label="Export" onPress={() => void Share.share({ message: csv(data) }).catch(() => {})} />}
      footer={<Quiet label={sure ? 'Tap again to clear all' : 'Clear history'} onPress={async () => { if (!sure) return setSure(true); await api('DELETE', '/checks'); setSure(false); await reload(); }} />}>
      <T kind="title">Past checks</T>
      <View>{data.map((c) => <Row key={c.id} title={c.host} detail={ago(c.at)} value={c.ok ? `${c.ms} ms` : 'Down'} onPress={() => router.push(`/result/${c.id}`)} />)}</View>
    </Screen>
  );
}
