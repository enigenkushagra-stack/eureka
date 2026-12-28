import { useGlobalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { ApiError, api } from '@/lib/api';
import { useProject } from '@/lib/project';
import type { Project } from '@/lib/types';
import { Primary, Quiet, Screen, T, Waiting, color, face, useWide } from './kit';

/** Events per hour for the last day. */
export function Bars({ hourly, height }: { hourly: number[]; height: number }) {
  const peak = Math.max(1, ...hourly);
  return (
    <View accessible accessibilityLabel={`${hourly.reduce((a, b) => a + b, 0)} in 24 hours`} style={[s.bars, { height }]}>
      {hourly.map((n, i) => <View key={i} style={{ flex: 1, height: n ? Math.max(3, (n / peak) * height) : 1, borderRadius: 1, backgroundColor: n ? color.action : color.line }} />)}
    </View>
  );
}

export function Stats({ items }: { items: [string, string][] }) {
  const wide = useWide();
  return (
    <View style={[s.stats, wide && { gap: 72 }]}>
      {items.map(([value, label]) => (
        <View key={label} style={{ gap: 4 }}>
          <T kind="title" style={[{ fontVariant: ['tabular-nums'] }, wide ? { fontSize: 56, lineHeight: 60, letterSpacing: -2 } : { fontSize: 32, lineHeight: 36 }]}>{value}</T>
          <T kind="label">{label}</T>
        </View>
      ))}
    </View>
  );
}

/** First visit: explains the product and offers a full example. */
function Welcome() {
  const router = useRouter();
  const wide = useWide();
  const { refresh, choose } = useProject();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  async function example() {
    setBusy(true);
    try {
      const made = await api<Project>('POST', '/projects/example');
      choose(made.id);
      await refresh();
      router.navigate('/issues');
    } catch (e) {
      setNote((e as ApiError).message);
      setBusy(false);
    }
  }
  // The landing page's demo button comes here and goes straight in.
  const { demo } = useGlobalSearchParams<{ demo?: string }>();
  const asked = useRef(false);
  useEffect(() => {
    if (!demo || asked.current) return;
    asked.current = true;
    void example();
  });
  if (demo && !note) return <Waiting error={null} retry={example} />;
  return (
    <Screen stacked back={false} footer={<><Primary label="Show me an example" busy={busy} onPress={example} /><Quiet label="Connect my own app" onPress={() => router.push('/projects')} />{Platform.OS === 'web' ? <Quiet label="Sign in" onPress={() => router.push('/signin')} /> : null}</>}>
      <T kind="title" style={wide ? { fontSize: 72, lineHeight: 84, letterSpacing: -1, maxWidth: 1040, fontFamily: face.display } : { fontSize: 38, lineHeight: 48, letterSpacing: -0.5, fontFamily: face.display }}>See what is breaking in your app.</T>
      <T style={{ maxWidth: 620, fontSize: 18, lineHeight: 28 }}>When your website or app hits an error, Eureka records it: what broke, where in the code, how many people it hit, and what they did just before.</T>
      {note ? <T accessibilityLiveRegion="polite">{note}</T> : null}
    </Screen>
  );
}

/** Wraps screens about one app: handles loading, no apps yet, and no data yet. */
export function ForProject({ children }: { children: (project: Project) => ReactNode }) {
  const { projects, me, current, error, refresh } = useProject();
  if (!projects) return <Waiting error={error} retry={refresh} />;
  if (!current) return <Welcome />;
  if (!current.example && me && !me.pro) return <Locked project={current} ended={!!me.trialUntil} />;
  return children(current);
}

function Locked({ project, ended }: { project: Project; ended: boolean }) {
  const router = useRouter();
  return (
    <Screen stacked back={false} footer={<><Primary label={ended ? 'See plans' : 'Start free trial'} onPress={() => router.push('/paywall')} /><Quiet label="Switch app" onPress={() => router.push('/projects')} /></>}>
      <T kind="title">{ended ? 'Your free trial has ended.' : `${project.name} is waiting.`}</T>
      <T style={{ maxWidth: 620 }}>{ended ? `New errors in ${project.name} are not being recorded. Choose a plan to carry on. Detailed records are deleted after 90 days.` : 'Start your free trial to see its errors and record new ones.'}</T>
    </Screen>
  );
}

export function ProjectName({ project }: { project: Project }) {
  const router = useRouter();
  return <Quiet label={project.example ? `${project.name} · made-up data` : project.name} onPress={() => router.push('/projects')} />;
}

const s = StyleSheet.create({
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 32 },
});
