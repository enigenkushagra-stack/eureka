import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/lib/api';
import type { Log, Project } from '@/lib/types';
import { ago } from '@/lib/words';
import { Field, Quiet, Screen, T, Waiting, color } from '@/ui/kit';
import { ForProject, ProjectName } from '@/ui/parts';

const LEVELS = [['', 'All'], ['error', 'Errors'], ['warning', 'Warnings'], ['info', 'Info']] as const;

function Lines({ project }: { project: Project }) {
  const [level, setLevel] = useState<string>('');
  const [query, setQuery] = useState('');
  const { data, error, reload } = useApi<Log[]>(`/projects/${project.id}/logs?level=${level}&query=${encodeURIComponent(query)}`);
  if (!data) return <Waiting error={error} retry={reload} />;
  return (
    <Screen stacked>
      <View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><ProjectName project={project} /><Quiet label="Refresh" onPress={reload} /></View>
        <T kind="title">Logs</T>
      </View>
      <T style={{ maxWidth: 620 }}>A diary your app writes as it works. Developers add lines with eureka.log('message').</T>
      <View>
        <View style={{ flexDirection: 'row', gap: 24 }}>{LEVELS.map(([v, l]) => <Quiet key={l} label={l} selected={v === level} onPress={() => setLevel(v)} />)}</View>
        <Field label="Search" value={query} onChangeText={setQuery} placeholder="payment" autoCapitalize="none" />
        {data.map((l) => (
          <View key={l.id} style={s.line}>
            <T dim style={{ width: 88 }}>{ago(l.at)}</T>
            <T kind={l.level === 'info' || l.level === 'debug' ? 'body' : 'strong'} style={{ flex: 1 }} selectable>{l.message}</T>
            <T kind="label" style={{ paddingTop: 4 }}>{l.level}</T>
          </View>
        ))}
        {data.length ? null : <T dim style={{ paddingVertical: 24 }}>{query || level ? 'Nothing matches.' : 'No lines yet.'}</T>}
      </View>
    </Screen>
  );
}

export default function Logs() {
  return <ForProject>{(project) => <Lines key={project.id} project={project} />}</ForProject>;
}
const s = StyleSheet.create({ line: { flexDirection: 'row', gap: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: color.line } });
