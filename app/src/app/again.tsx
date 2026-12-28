import { useLocalSearchParams, useRouter } from 'expo-router';
import { Primary, Quiet, Screen, T } from '@/ui/kit';

export default function Again() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  return (
    <Screen stacked footer={<><Primary label="Race a rival" onPress={() => router.push(`/check?versus=${id}`)} /><Quiet label="Done for now" onPress={() => router.dismissTo('/check')} /></>}>
      <T kind="title" style={{ fontSize: 56, lineHeight: 60, letterSpacing: -2 }}>Now race someone.</T>
      <T dim>Pick a rival site. We check it the same way and put both side by side.</T>
    </Screen>
  );
}
