import { StyleSheet, View } from 'react-native';
import { useApi } from '@/lib/api';
import type { Project, Speed } from '@/lib/types';
import { count, duration } from '@/lib/words';
import { Screen, Section, T, Waiting, color, useWide } from '@/ui/kit';
import { ForProject, ProjectName } from '@/ui/parts';

function List({ label, items }: { label: string; items: Speed[] }) {
  const wide = useWide();
  const longest = Math.max(1, ...items.map((i) => i.slow));
  if (!items.length) return null;
  return (
    <Section label={label}>
      {items.map((i) => (
        <View key={i.name} style={s.row}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 16 }}>
            <T kind="strong" numberOfLines={1} style={{ flex: 1 }}>{i.name}</T>
            <T kind="title" style={{ fontSize: 28, lineHeight: 32, letterSpacing: -0.8, fontVariant: ['tabular-nums'] }}>{duration(i.typical)}</T>
          </View>
          <View style={{ height: 6, backgroundColor: color.line }}>
            <View style={{ position: 'absolute', height: 6, width: `${(i.slow / longest) * 100}%`, backgroundColor: color.dim }} />
            <View style={{ height: 6, width: `${(i.typical / longest) * 100}%`, backgroundColor: color.ink }} />
          </View>
          <T dim>{`Slowest 5% take ${duration(i.slow)} or more. ${Math.round(i.happy)} / 100 speed score.${i.failRate ? ` ${i.failRate < 1 ? 'Under 1' : Math.round(i.failRate)}% failed.` : ''}${wide ? ` Measured ${count(i.count, 'time')}.` : ''}`}</T>
        </View>
      ))}
    </Section>
  );
}

function Speeds({ project }: { project: Project }) {
  const { data, error, reload } = useApi<Speed[]>(`/projects/${project.id}/performance`);
  if (!data) return <Waiting error={error} retry={reload} />;
  const slowest = [...data].filter((d) => d.happy < 70).sort((a, b) => b.typical - a.typical)[0];
  return (
    <Screen stacked>
      <View>
        <ProjectName project={project} />
        <T kind="title">{!data.length ? 'No timings yet.' : slowest ? `${slowest.name} is slow.` : 'Nothing is slow.'}</T>
      </View>
      <T style={{ maxWidth: 620 }}>{data.length ? 'How long people really waited in the last 7 days. The bright bar is a typical wait. The grey bar is the slowest 5%.' : 'Timings appear once your app is connected and people visit it.'}</T>
      <List label="Pages" items={data.filter((d) => d.kind === 'page')} />
      <List label="Requests to servers" items={data.filter((d) => d.kind === 'request')} />
    </Screen>
  );
}

export default function Performance() {
  return <ForProject>{(project) => <Speeds key={project.id} project={project} />}</ForProject>;
}
const s = StyleSheet.create({ row: { paddingVertical: 16, gap: 8, borderBottomWidth: 1, borderColor: color.line } });
