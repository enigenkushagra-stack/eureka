import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, useApi } from '@/lib/api';
import type { Monitor } from '@/lib/types';
import { ago, every, rate } from '@/lib/words';
import { Primary, Quiet, Row, Screen, T, Waiting, color } from '@/ui/kit';

function One({ m, reload }: { m: Monitor; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const last = m.runs[0];
  const state = m.paused ? 'Paused' : { waiting: 'Waiting', up: 'Up', down: 'Down' }[m.state];
  const act = async (method: string, body?: unknown) => { await api(method, `/monitors/${m.id}`, body).catch(() => {}); await reload(); };
  return (
    <View>
      <Row title={m.name} detail={`${every(m.config.everyMin)}${last ? ` · last ${ago(last.at)}` : ''}`} value={state} onPress={() => setOpen(!open)} />
      {open ? (
        <View style={s.more}>
          <View style={s.runs} accessible accessibilityLabel={`Last ${m.runs.length} runs, ${m.runs.filter((r) => r.outcome !== 'ok').length} failed`}>
            {[...m.runs].reverse().map((r, i) => <View key={i} style={[s.run, r.outcome !== 'ok' && s.failed]} />)}
          </View>
          <T dim>{m.uptime === null ? 'No runs yet.' : `${rate(m.uptime)}% good over 30 days.${last?.reason ? ` ${last.reason}` : ''}`}</T>
          <View style={s.acts}>
            <Quiet label={m.paused ? 'Resume' : 'Pause'} onPress={() => void act('PATCH', { paused: !m.paused })} />
            <Quiet label={sure ? 'Tap again to remove' : 'Remove'} onPress={() => (sure ? void act('DELETE') : setSure(true))} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

export default function Monitors() {
  const router = useRouter();
  const { data, error, reload } = useApi<Monitor[]>('/monitors');
  if (!data) return <Waiting error={error} retry={reload} />;
  const down = data.filter((m) => m.state === 'down' && !m.paused).length;
  return (
    <Screen stacked footer={<Primary label="Watch something" onPress={() => router.push('/watch')} />}>
      <T kind="title">{!data.length ? 'Nothing watched yet.' : down ? `${down} down.` : 'All standing.'}</T>
      <T dim>Eureka visits your sites on a schedule and tells you when one stops answering.</T>
      <View style={{ flexDirection: 'row', gap: 32 }}>
        <Quiet label="Check a site once" onPress={() => router.push('/check')} />
        <Quiet label="Past checks" onPress={() => router.push('/history')} />
      </View>
      {data.length ? <View>{data.map((m) => <One key={m.id} m={m} reload={reload} />)}</View> : null}
    </Screen>
  );
}
const s = StyleSheet.create({
  more: { paddingVertical: 16, gap: 12, borderBottomWidth: 1, borderColor: color.line },
  runs: { height: 32, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  run: { width: 6, height: 32, backgroundColor: color.ink },
  failed: { height: 4 },
  acts: { flexDirection: 'row', gap: 32 },
});
