import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { api, useApi } from '@/lib/api';
import { routeFor } from '@/lib/push';
import type { Alert } from '@/lib/types';
import { ago } from '@/lib/words';
import { Row, Screen, T, Waiting } from '@/ui/kit';

export default function Alerts() {
  const router = useRouter();
  const { data, error, reload } = useApi<Alert[]>('/alerts');
  const unread = data?.some((a) => !a.read);
  useEffect(() => { if (unread) void api('POST', '/alerts/read').catch(() => {}); }, [unread]);
  if (!data) return <Waiting error={error} retry={reload} />;
  return (
    <Screen>
      <T kind="title">{data.length ? 'Alerts' : 'All quiet.'}</T>
      <View>{data.map((a) => <Row key={a.id} title={a.title} detail={a.body} value={a.read ? ago(a.at) : 'New'} onPress={() => router.push(routeFor(a.target) as never)} />)}</View>
    </Screen>
  );
}
