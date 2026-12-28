import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { useApi } from '@/lib/api';
import type { Check } from '@/lib/types';
import { size } from '@/lib/words';
import { Primary, Row, Screen, Section, T, Waiting } from '@/ui/kit';

const STEPS = [['lookup', 'Finding the server'], ['connect', 'Connecting'], ['secure', 'Securing the connection'], ['wait', 'Waiting for the server'], ['download', 'Downloading']] as const;
const FIXES: Record<string, [string, string]> = {
  lookup: ['Slow to find.', 'Finding the server took longest. A faster DNS provider helps most.'],
  connect: ['Too far away.', 'Connecting took longest. Serve from a location closer to visitors.'],
  secure: ['Slow handshake.', 'Securing the connection took longest. Turn on TLS 1.3 and session resumption.'],
  wait: ['Slow to think.', 'The server took longest. Cache the page or speed up its slowest query.'],
  download: ['Heavy page.', 'Downloading took longest. Compress the page or send less of it.'],
};

export default function Breakdown() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data, error, reload } = useApi<Check>(`/checks/${id}`);
  if (!data) return <Waiting error={error} retry={reload} />;
  if (data.locked) {
    return (
      <Screen footer={<Primary label="See what it costs" onPress={() => router.push('/paywall')} />}>
        <T kind="title">See where the time goes.</T>
        <Section label="In the full breakdown">
          {['Every step of the visit, timed', 'The one fix that helps most', 'Page weight and redirects', 'Missing security protections'].map((t) => <Row key={t} title={t} />)}
        </Section>
      </Screen>
    );
  }
  const { timing } = data;
  const worst = timing && STEPS.map(([k]) => k).reduce((a, b) => (timing[b] > timing[a] ? b : a));
  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <T kind="title">{worst ? FIXES[worst][0] : 'No answer.'}</T>
        <T>{worst ? FIXES[worst][1] : data.reason}</T>
      </View>
      {timing ? <Section label="Where the time went">{STEPS.map(([k, name]) => <Row key={k} title={name} value={`${timing[k]} ms`} />)}</Section> : null}
      <Section label="The page">
        <Row title="Speed score" value={`${data.score} / 100`} />
        {data.bytes !== undefined ? <Row title="Page weight" value={size(data.bytes)} detail="The first document, without images" /> : null}
        {data.certDays != null ? <Row title="Certificate" value={`${data.certDays} days left`} /> : null}
        <Row title="Redirects" value={String(data.redirects?.length ?? 0)} detail={data.redirects?.map((r) => r.url).join('\n')} />
      </Section>
      {data.hardening ? <Section label="Protection">{data.hardening.map((h) => <Row key={h.key} title={h.meaning} detail={h.key} value={h.present ? 'On' : 'Missing'} />)}</Section> : null}
    </Screen>
  );
}
