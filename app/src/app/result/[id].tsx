import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useApi } from '@/lib/api';
import type { Check } from '@/lib/types';
import { Primary, Quiet, Screen, T, Waiting } from '@/ui/kit';
import { Poster } from '@/ui/slab';

export default function Result() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data, error, reload } = useApi<Check>(`/checks/${id}`);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const ok = data?.ok;
  useEffect(() => {
    if (ok === undefined || Platform.OS === 'web') return;
    void Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error);
  }, [ok]);
  if (!data) return <Waiting error={error} retry={reload} />;
  return (
    <Screen side={data.reason ? <T>{data.reason}</T> : null} right={<Quiet label="New check" onPress={() => router.dismissTo('/check')} />}
      footer={
        <>
          <Primary label="Make my card" onPress={() => router.push(`/share/${id}`)} />
          <View style={s.pair}>
            <Quiet label="Full breakdown" onPress={() => router.push(`/breakdown/${id}`)} />
            <Quiet label="Keep watching" onPress={() => router.push(`/watch?url=${encodeURIComponent(data.url)}`)} />
          </View>
        </>
      }>
      <View style={s.stage} onLayout={(e) => setBox(e.nativeEvent.layout)}>
        {box ? <View style={s.poster}><Poster check={data} width={box.width} height={box.height} /></View> : null}
      </View>
    </Screen>
  );
}
const s = StyleSheet.create({
  stage: { flex: 1, minHeight: 264 },
  // Out of the flow, so the stage can shrink again when the window does.
  poster: { position: 'absolute', top: 0, left: 0 },
  pair: { flexDirection: 'row', justifyContent: 'space-between' },
});
