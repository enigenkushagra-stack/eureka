import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useApi } from '@/lib/api';
import type { Health, Issue, Project } from '@/lib/types';
import { LABELS, ago, count, rate } from '@/lib/words';
import { Field, Primary, Quiet, Row, Screen, Section, T, Waiting, color, face, useWide } from '@/ui/kit';
import { Bars, ForProject, ProjectName, Stats } from '@/ui/parts';

const STATES = [['open', 'To fix'], ['resolved', 'Fixed'], ['archived', 'Hidden']] as const;
const SORTS = [['last_seen', 'Latest'], ['events', 'Most often'], ['priority', 'Most serious'], ['first_seen', 'Newest']] as const;

function IssueRow({ issue }: { issue: Issue }) {
  const router = useRouter();
  const wide = useWide();
  const label = LABELS[issue.label] ?? issue.label;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(`/issue/${issue.id}`)} style={({ pressed }) => [s.row, pressed && { opacity: 0.5 }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T kind="strong" numberOfLines={1}>{issue.message || issue.type}</T>
        <T dim numberOfLines={1}>{issue.type}{issue.culprit ? `, ${issue.culprit}` : ''}</T>
        <T dim numberOfLines={1}>{label} · last {ago(issue.last_seen)}{wide ? '' : ` · ${count(issue.users, 'person', 'people')}`}</T>
      </View>
      {wide ? <View style={{ width: 176 }}><Bars hourly={issue.hourly} height={40} /></View> : null}
      <T kind="strong" style={s.number}>{issue.events.toLocaleString('en-US')}</T>
      {wide ? <T kind="strong" style={s.number}>{issue.users.toLocaleString('en-US')}</T> : null}
    </Pressable>
  );
}

function Feed({ project }: { project: Project }) {
  const router = useRouter();
  const wide = useWide();
  const [status, setStatus] = useState<string>('open');
  const [sort, setSort] = useState<string>('last_seen');
  const [query, setQuery] = useState('');
  const health = useApi<Health>(`/projects/${project.id}/health`);
  const issues = useApi<Issue[]>(`/projects/${project.id}/issues?status=${status}&sort=${sort}&query=${encodeURIComponent(query)}`);
  const h = health.data;
  const reload = () => { void health.reload(); void issues.reload(); };
  if (!h || !issues.data) return <Waiting error={health.error ?? issues.error} retry={reload} />;
  const more = wide ? null : <Quiet label="More" onPress={() => router.push('/more')} />;
  if (!h.ever) {
    return (
      <Screen stacked back={false} right={more} footer={<><Primary label="Connect it" onPress={() => router.push('/install')} /><Quiet label="Check again" onPress={reload} /></>}>
        <T kind="title">Waiting for {project.name}.</T>
        <T style={{ maxWidth: 620 }}>Nothing has arrived yet. Add one line to your website and its errors will show up here.</T>
      </Screen>
    );
  }
  return (
    <Screen stacked back={false} right={more}>
      <View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><ProjectName project={project} /><Quiet label="Refresh" onPress={reload} /></View>
        <T kind="title" style={wide ? { fontFamily: face.display, fontSize: 56, lineHeight: 68, letterSpacing: -0.5 } : { fontFamily: face.display, fontSize: 32, lineHeight: 42, letterSpacing: 0 }}>{h.open ? `${count(h.open, 'thing')} to fix.` : 'Nothing to fix.'}</T>
      </View>
      <Stats items={[[h.errorsToday.toLocaleString('en-US'), 'Errors today'], [h.peopleToday.toLocaleString('en-US'), 'People hit today'], [h.sessionRate === null ? '–' : `${rate(h.sessionRate)}%`, 'Visits with no crash']]} />
      <View style={{ gap: 8 }}>
        <View style={s.filters}>
          {STATES.map(([v, l]) => <Quiet key={v} label={l} selected={v === status} onPress={() => setStatus(v)} />)}
          {wide ? <View style={{ flex: 1 }} /> : <View style={{ width: '100%' }} />}
          {SORTS.map(([v, l]) => <Quiet key={v} label={l} selected={v === sort} onPress={() => setSort(v)} />)}
        </View>
        <Field label="Search" value={query} onChangeText={setQuery} placeholder="checkout" autoCapitalize="none" />
        {wide && issues.data.length ? (
          <View style={[s.row, { minHeight: 48 }]}>
            <T kind="label" style={{ flex: 1 }}>What broke</T><T kind="label" style={{ width: 176 }}>Last 24 hours</T><T kind="label" style={s.number}>Times</T><T kind="label" style={s.number}>People</T>
          </View>
        ) : null}
        {issues.data.map((i) => <IssueRow key={i.id} issue={i} />)}
        {issues.data.length ? null : <T dim style={{ paddingVertical: 24 }}>{query ? 'Nothing matches that search.' : status === 'open' ? 'No open problems.' : 'Nothing here.'}</T>}
      </View>
      {h.releases.length ? (
        <Section label="Versions of your app, last 7 days">
          {h.releases.map((r) => <Row key={r.release} title={r.release} detail={`${count(r.sessions, 'visit')}, ${Math.round(r.share)}% of recent ones`} value={`${rate(r.sessionRate)}% crash-free`} />)}
        </Section>
      ) : null}
    </Screen>
  );
}

export default function Issues() {
  return <ForProject>{(project) => <Feed key={project.id} project={project} />}</ForProject>;
}
const s = StyleSheet.create({
  row: { minHeight: 96, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 24, borderBottomWidth: 1, borderColor: color.line },
  number: { width: 72, textAlign: 'right', fontVariant: ['tabular-nums'] },
  filters: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24 },
});
