import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

/** Asks for permission and registers this phone. Returns a reason when it cannot. */
export async function enablePush(): Promise<string | null> {
  if (Platform.OS === 'web') return 'Notifications work in the phone app.';
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Alerts', importance: Notifications.AndroidImportance.MAX });
  }
  const asked = await Notifications.requestPermissionsAsync();
  if (asked.status !== 'granted') return 'Turn on notifications for Eureka in your phone settings.';
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) return 'Notifications are not set up in this build.';
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api('PATCH', '/me', { pushToken: data, tzOffset: new Date().getTimezoneOffset() });
  return null;
}

/** "issue:12" and "monitor:abc" are where a notification leads. */
export function routeFor(target: unknown): string {
  const [kind, id] = String(target ?? '').split(':');
  if (kind === 'issue' && id) return `/issue/${id}`;
  return kind === 'monitor' ? '/monitors' : '/alerts';
}
