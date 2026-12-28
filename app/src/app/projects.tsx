import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ApiError, api } from '@/lib/api';
import { useProject } from '@/lib/project';
import type { Project } from '@/lib/types';
import { Field, Primary, Quiet, Row, Screen, T, Waiting } from '@/ui/kit';

export default function Projects() {
  const router = useRouter();
  const { projects, current, error, choose, refresh } = useProject();
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  if (!projects) return <Waiting error={error} retry={refresh} />;

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch (e) {
      if (e instanceof ApiError && e.upgrade) router.push('/paywall');
      else setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const add = () => run(async () => {
    const made = await api<Project>('POST', '/projects', { name });
    choose(made.id);
    await refresh();
    setName('');
    router.push('/install');
  });
  const remove = (id: string) => {
    if (removing !== id) return setRemoving(id);
    void run(async () => { await api('DELETE', `/projects/${id}`); setRemoving(null); await refresh(); });
  };
  const example = () => run(async () => {
    const made = await api<Project>('POST', '/projects/example');
    choose(made.id);
    await refresh();
    router.navigate('/issues');
  });
  return (
    <Screen stacked footer={<><Primary label="Add this app" busy={busy} onPress={add} />{projects.some((p) => p.example) ? null : <Quiet label="Show me an example instead" onPress={example} />}</>}>
      <T kind="title">Your apps</T>
      {projects.length ? (
        <View>
          {projects.map((p) => (
            <View key={p.id}>
              <Row title={p.name} detail={p.example ? 'Made-up data, to try things out' : null} value={p.id === current?.id ? 'Showing' : 'Open'} onPress={() => { choose(p.id); router.navigate('/issues'); }} />
              <View style={{ flexDirection: 'row', gap: 32 }}>
                {p.example ? null : <Quiet label="How to connect" onPress={() => { choose(p.id); router.push('/install'); }} />}
                <Quiet label={removing === p.id ? 'Tap again to remove with all its data' : 'Remove'} onPress={() => remove(p.id)} />
              </View>
            </View>
          ))}
        </View>
      ) : null}
      <Field label="Add an app or website" value={name} onChangeText={(v) => { setName(v); setNote(null); }} onSubmitEditing={add} placeholder="My shop" maxLength={60} />
      {note ? <T accessibilityLiveRegion="polite">{note}</T> : null}
    </Screen>
  );
}
