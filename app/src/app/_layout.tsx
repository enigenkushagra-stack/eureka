import { Archivo_400Regular, Archivo_600SemiBold, Archivo_800ExtraBold, useFonts } from '@expo-google-fonts/archivo';
import { BowlbyOne_400Regular } from '@expo-google-fonts/bowlby-one';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { routeFor } from '@/lib/push';
import { ProjectProvider } from '@/lib/project';
import { color } from '@/ui/kit';

export default function Layout() {
  const [loaded, failed] = useFonts({ Archivo_400Regular, Archivo_600SemiBold, Archivo_800ExtraBold, BowlbyOne_400Regular });
  const router = useRouter();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (r: Notifications.NotificationResponse) => router.push(routeFor(r.notification.request.content.data?.target) as never);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [router]);
  // If the font cannot load, the system face is better than a blank screen.
  if (!loaded && !failed) return <View style={{ flex: 1, backgroundColor: color.ground }} />;
  return (
    <ProjectProvider>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, animation: 'fade', animationDuration: 220, contentStyle: { backgroundColor: color.ground } }} />
    </ProjectProvider>
  );
}
