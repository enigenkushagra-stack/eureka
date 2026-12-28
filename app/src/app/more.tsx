import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Row, Screen, T } from '@/ui/kit';

const PLACES = [
  ['/performance', 'Speed', 'Which pages and requests are slow'],
  ['/logs', 'Logs', 'Messages your app wrote'],
  ['/monitors', 'Uptime', 'Is your site up?'],
  ['/alerts', 'Alerts', 'What needed your attention'],
  ['/projects', 'Your apps', 'Switch, add or remove'],
  ['/settings', 'Settings', 'Notifications, plan and data'],
] as const;

export default function More() {
  const router = useRouter();
  return (
    <Screen>
      <T kind="title">More</T>
      <View>
        {PLACES.map(([to, title, detail]) => <Row key={to} title={title} detail={detail} onPress={() => router.push(to)} />)}
      </View>
    </Screen>
  );
}
