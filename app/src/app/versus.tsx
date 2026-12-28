import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { useApi } from '@/lib/api';
import type { Check } from '@/lib/types';
import { leanOf } from '@/lib/words';
import { Primary, Quiet, Screen, T, Waiting, color, useWide } from '@/ui/kit';
import { Slab } from '@/ui/slab';

function verdict(a: Check, b: Check) {
  if (!a.ok && !b.ok) return 'Both are down.';
  if (!a.ok || !b.ok) return `${(a.ok ? a : b).host} wins. The other is down.`;
  const [x, y] = [a.ms ?? 0, b.ms ?? 0];
  // Under a tenth apart is noise for a single visit each.
  if (Math.abs(x - y) < Math.max(x, y) * 0.1) return 'Too close to call.';
  return `${(x < y ? a : b).host} wins by ${Math.abs(x - y).toLocaleString('en-US')} ms.`;
}

export default function Versus() {
  const { a, b } = useLocalSearchParams<{ a: string; b: string }>();
  const router = useRouter();
  const wide = useWide();
  const one = useApi<Check>(`/checks/${a}`);
  const two = useApi<Check>(`/checks/${b}`);
  if (!one.data || !two.data) return <Waiting error={one.error ?? two.error} retry={() => { void one.reload(); void two.reload(); }} />;
  return (
    <Screen footer={<><Primary label="Race another" onPress={() => router.replace(`/check?versus=${a}`)} /><Quiet label="New check" onPress={() => router.dismissTo('/check')} /></>}>
      <T kind="title">{verdict(one.data, two.data)}</T>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <View style={{ flexDirection: 'row', gap: 16 }}>
          {[one.data, two.data].map((c) => (
            <View key={c.id} style={{ flex: 1, gap: 8 }}>
              <Slab lean={leanOf(c)} height={wide ? 280 : 144} />
              <View style={{ height: 2, backgroundColor: color.ink }} />
              <T kind="figure" style={wide ? { fontSize: 120, lineHeight: 124, letterSpacing: -6 } : { fontSize: 52, lineHeight: 56, letterSpacing: -2.6 }} numberOfLines={1} adjustsFontSizeToFit>{c.ok ? (c.ms ?? 0).toLocaleString('en-US') : (c.status ?? 'Down')}</T>
              <T kind="label" numberOfLines={1}>{c.host}</T>
            </View>
          ))}
        </View>
      </View>
    </Screen>
  );
}
