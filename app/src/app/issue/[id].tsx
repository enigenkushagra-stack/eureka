import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, useApi } from '@/lib/api';
import type { IssueDetail } from '@/lib/types';
import { LABELS, ago, count, explain } from '@/lib/words';
import { Choice, Field, Primary, Quiet, Row, Screen, Section, T, Waiting, color, useWide } from '@/ui/kit';
import { Bars, Stats } from '@/ui/parts';

const HIDE = [
  { label: 'Until it gets worse', body: { mode: 'escalating' } },
  { label: 'For a day', body: { mode: 'time', value: 86_400_000 } },
  { label: 'Until it happens 100 more times', body: { mode: 'events', value: 100 } },
  { label: 'Until it hits 10 more people', body: { mode: 'users', value: 10 } },
  { label: 'Forever', body: { mode: 'forever' } },
];
const NAMES: Record<string, string> = { browser: 'Browser', system: 'System', device: 'Device', page: 'Page', release: 'Version' };

export default function IssueScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const wide = useWide();
  const [back, setBack] = useState(0);
  const { data, error, reload } = useApi<IssueDetail>(`/issues/${id}?back=${back}`);
  const [hiding, setHiding] = useState(false);
  const [sure, setSure] = useState(false);
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  if (!data) return <Waiting error={error} retry={reload} />;

  async function act(body: object) {
    try {
      await api('POST', `/issues/${id}`, body);
      setHiding(false);
      setNote(null);
      return true;
    } catch (e) {
      setNote((e as Error).message);
      return false;
    }
  }
  const change = async (body: object) => { if (await act(body)) await reload(); };
  const open = data.status === 'open';
  const { latest } = data;
  const meaning = explain(data.type, data.message);
  return (
    <Screen right={<T kind="label" style={{ color: color.ink }}>{LABELS[data.label] ?? data.label}</T>}
      footer={
        <>
          {note ? <T accessibilityLiveRegion="polite">{note}</T> : null}
          <Primary label={open ? 'Mark as fixed' : 'Reopen'} onPress={() => void change({ action: open ? 'resolve' : 'reopen' })} />
          {open ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              {latest?.release ? <Quiet label="Fixed in next version" onPress={() => void change({ action: 'resolve', mode: 'release' })} /> : <View />}
              <Quiet label="Hide" onPress={() => setHiding(!hiding)} />
            </View>
          ) : null}
        </>
      }
      side={hiding ? <Section label="Hide it">{HIDE.map((a) => <Row key={a.label} title={a.label} onPress={() => void change({ action: 'archive', ...a.body })} />)}</Section> : null}>
      <View style={{ gap: 12 }}>
        <T kind="label">{data.type}</T>
        <T kind="title" selectable numberOfLines={4} style={wide ? undefined : { fontSize: 30, lineHeight: 36, letterSpacing: -0.7 }}>{data.message || data.type}</T>
        {meaning ? <T>{meaning}</T> : null}
      </View>
      <Stats items={[[data.events.toLocaleString('en-US'), data.events === 1 ? 'Time' : 'Times'], [data.users.toLocaleString('en-US'), data.users === 1 ? 'Person' : 'People']]} />
      <Section label="Last 24 hours"><Bars hourly={data.hourly} height={72} /></Section>

      {latest ? (
        <View style={s.stepper}>
          <T style={{ flex: 1 }}>{back === 0 ? 'Latest time it happened' : `${count(back, 'time')} earlier`}, {ago(latest.at)}</T>
          {back + 1 < data.stored ? <Quiet label="Older" onPress={() => setBack(back + 1)} /> : null}
          {back > 0 ? <Quiet label="Newer" onPress={() => setBack(back - 1)} /> : null}
        </View>
      ) : null}
      {latest?.trail?.length ? (
        <Section label="What the person did before it broke">
          {latest.trail.map((step, i) => (
            <View key={i} style={s.step}>
              <T dim style={s.when}>{step.at ? `${Math.max(0, Math.round((latest.at - step.at) / 1000))} s before` : ''}</T>
              <T style={{ flex: 1 }}>{step.text}</T>
            </View>
          ))}
          <View style={[s.step, { borderBottomWidth: 0 }]}><T style={s.when} kind="strong">Then</T><T kind="strong" style={{ flex: 1 }}>It broke</T></View>
        </Section>
      ) : null}
      {latest?.frames?.length ? (
        <Section label="Where in the code">
          {latest.frames.slice(0, 20).map((f, i) => <Row key={i} title={f.function ?? 'Unnamed code'} detail={`${f.file ?? '?'}${f.line ? `, line ${f.line}` : ''}`} value={f.inApp === false ? 'Not yours' : i === 0 ? 'Start here' : undefined} />)}
        </Section>
      ) : null}
      {data.breakdown.length ? (
        <Section label="Who it happens to">
          <View style={s.groups}>
            {data.breakdown.map((group) => (
              <View key={group.name} style={{ width: wide ? '46%' : '100%', gap: 8 }}>
                <T kind="strong">{NAMES[group.name] ?? group.name}</T>
                {group.values.map((v) => (
                  <View key={v.value} style={{ gap: 4 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 16 }}><T numberOfLines={1} style={{ flex: 1 }}>{v.value}</T><T dim>{v.share > 0 && v.share < 1 ? '<1' : Math.round(v.share)}%</T></View>
                    <View style={{ height: 3, backgroundColor: color.line }}><View style={{ height: 3, width: `${v.share}%`, backgroundColor: color.ink }} /></View>
                  </View>
                ))}
              </View>
            ))}
          </View>
        </Section>
      ) : null}
      <Choice label="How serious" value={data.priority} onChange={(priority) => void change({ action: 'priority', priority })} options={[{ value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} />
      <Section label="History">
        <Field label="Add a note" value={text} onChangeText={setText} maxLength={500} placeholder="Looks like the new cart" onSubmitEditing={async () => { if (await act({ action: 'comment', text })) { setText(''); await reload(); } }} returnKeyType="send" />
        {data.activity.map((a, i) => <Row key={i} title={a.text} detail={ago(a.at)} />)}
      </Section>
      <Quiet label={sure ? 'Tap again to delete for good' : 'Delete'} onPress={async () => { if (!sure) return setSure(true); if (await act({ action: 'delete' })) router.dismissTo('/issues'); }} />
    </Screen>
  );
}
const s = StyleSheet.create({
  stepper: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 24, borderTopWidth: 2, borderColor: color.ink },
  step: { flexDirection: 'row', gap: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: color.line },
  when: { width: 96 },
  groups: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 32 },
});
