import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';
import { API_URL } from '@/lib/config';
import type { Project } from '@/lib/types';
import { Primary, Quiet, Screen, Section, T } from '@/ui/kit';
import { ForProject } from '@/ui/parts';

function Steps({ project }: { project: Project }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const tag = `<script async src="${API_URL}/sdk.js" data-key="${project.key}" data-release="1.0"></script>`;
  const copy = () => void Clipboard.setStringAsync(tag).then(() => setCopied(true), () => {});
  return (
    <Screen stacked footer={<><Primary label={copied ? 'Copied' : 'Copy the line'} onPress={copy} /><Quiet label="I added it, show my errors" onPress={() => router.navigate('/issues')} /><Quiet label="No website? Try the practice shop" onPress={() => void Linking.openURL(`${API_URL}/practice.html?key=${project.key}`)} /></>}>
      <T kind="title">Connect {project.name}.</T>
      <Section label="1. Copy this line"><T selectable>{tag}</T></Section>
      <Section label="2. Paste it into your website"><T>Put it near the top of every page, just after the opening head tag. If someone else built your site, send them this line.</T></Section>
      <Section label="3. Test it"><T>Open your website, then open the browser console and run:</T><T selectable>{"setTimeout(() => { throw new Error('Test from me') })"}</T></Section>
      <T dim>{/localhost|127\.0\.0\.1/.test(API_URL) ? 'Eureka is running on this computer, so only sites on this computer can reach it for now.' : 'Typed text, passwords and cookies are never recorded. Detailed records are deleted after 90 days.'}</T>
    </Screen>
  );
}

export default function Install() {
  return <ForProject>{(project) => <Steps project={project} />}</ForProject>;
}
