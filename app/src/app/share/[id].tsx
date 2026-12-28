import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useRef, useState, type ComponentRef } from 'react';
import { PixelRatio, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { useApi } from '@/lib/api';
import type { Check } from '@/lib/types';
import { TONES, caption, type Tone } from '@/lib/words';
import { Primary, Quiet, Screen, T, Waiting, color, useWide } from '@/ui/kit';
import { Poster } from '@/ui/slab';

type Card = ComponentRef<typeof View>;

/** Shares the image. Returns false when the person closed the sheet. */
async function shareCard(view: Card, text: string) {
  if (Platform.OS !== 'web') {
    const file = await captureRef(view, { format: 'png', quality: 1, result: 'tmpfile', width: 1080 / PixelRatio.get(), height: 1350 / PixelRatio.get() });
    await Sharing.shareAsync(file, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: text });
    return true;
  }
  const uri = await captureRef(view, { format: 'png', quality: 1, result: 'data-uri' });
  const file = new File([await (await fetch(uri)).blob()], 'eureka.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
      throw e;
    }
  }
  const link = document.createElement('a');
  link.href = uri;
  link.download = 'eureka.png';
  link.click();
  return true;
}

export default function Share() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const screen = useWindowDimensions();
  const wide = useWide();
  const { data, error, reload } = useApi<Check>(`/checks/${id}`);
  const card = useRef<Card>(null);
  const [tone, setTone] = useState<Tone>('FLEX');
  const [turn, setTurn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('The caption is copied when you share, ready to paste.');
  if (!data) return <Waiting error={error} retry={reload} />;

  const text = caption(data, tone, turn);
  // A 4:5 card, small enough that the caption and button stay on screen with it.
  const height = wide ? Math.min(screen.height - 200, 720) : Math.min(screen.height * 0.46, (Math.min(screen.width, 520) - 48) * 1.25);

  async function share() {
    if (!card.current) return;
    setBusy(true);
    try {
      await Clipboard.setStringAsync(text).catch(() => {});
      if (await shareCard(card.current, text)) router.push(`/again?id=${id}`);
    } catch {
      setNote('The card could not be shared. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const words = (
    <View style={{ gap: 8 }}>
      <View style={s.tones}>
        {TONES.map((t) => <Quiet key={t} label={t} selected={t === tone} onPress={() => { setTone(t); setTurn(0); }} />)}
        <View style={{ flex: 1 }} />
        <Quiet label="Rewrite" onPress={() => setTurn(turn + 1)} />
      </View>
      <T kind="strong" style={{ minHeight: 48 }} accessibilityLiveRegion="polite">{text}</T>
      <T dim>{note}</T>
    </View>
  );
  return (
    <Screen side={words} footer={<Primary label="SHARE MY CARD" busy={busy} onPress={share} />}>
      <View style={[s.frame, wide && { alignSelf: 'flex-start' }]}>
        <View ref={card} collapsable={false}><Poster check={data} width={height * 0.8} height={height} card /></View>
      </View>
    </Screen>
  );
}
const s = StyleSheet.create({
  frame: { alignSelf: 'center', borderWidth: 1, borderColor: color.line },
  tones: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20 },
});
