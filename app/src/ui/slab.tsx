import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { APP_NAME, SHORT_LINK } from '@/lib/config';
import type { Check } from '@/lib/types';
import { headlineOf, leanOf } from '@/lib/words';
import { T, color, face } from './kit';

/** Stands on its bottom right corner: straight when fast, leaning when slow, flat when down. */
export function Slab({ lean, height, still }: { lean: number; height: number; still?: boolean }) {
  const calm = useReducedMotion();
  const fixed = still || calm;
  // A fallen slab bounces on the floor instead of swinging through it.
  const flat = lean > 45;
  const angle = useSharedValue(fixed ? lean : flat ? 0 : lean + 10);
  useEffect(() => {
    angle.value = fixed ? lean : withSpring(lean, { damping: 20, stiffness: 260 });
  }, [angle, fixed, lean]);
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${flat ? 90 - Math.abs(90 - angle.value) : angle.value}deg` }] }));
  const width = height * 0.3;
  return (
    <View style={{ height, width: height, alignItems: 'flex-start', justifyContent: 'flex-end' }}>
      <Animated.View style={[{ width, height, borderRadius: height * 0.03, backgroundColor: color.amber, transformOrigin: 'bottom right' }, turn]} />
    </View>
  );
}

/** The result as a poster. Used by the result screen and, unanimated, by the share card. */
export function Poster({ check, width, height, card }: { check: Check; width: number; height: number; card?: boolean }) {
  const figure = check.ok ? (check.ms ?? 0).toLocaleString('en-US') : check.status ? String(check.status) : 'Down';
  // The card is drawn for 312 wide and scales as a whole, so it never clips on a small phone.
  const k = card ? width / 312 : 1;
  const pad = card ? 24 * k : 0;
  const inner = width - pad * 2;
  // Sized so the longest figure still fills the width without touching the edge.
  const fontSize = Math.min(inner / (figure.length * (figure === 'Down' ? 0.72 : 0.6)), height * (card ? 0.27 : 0.3), card ? 208 * k : 320);
  const tiny = card && { fontSize: 12 * k, lineHeight: 16 * k, letterSpacing: 1.8 * k };
  const small = card || height < 380;
  const unit = check.ok ? (card ? 'Milliseconds' : 'Milliseconds to answer') : check.status ? 'Error code' : 'No answer';
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${check.host}. ${headlineOf(check)} ${unit}: ${figure}.`}
      style={{ width, height, padding: pad, backgroundColor: color.ground, justifyContent: 'space-between', overflow: 'hidden' }}>
      <View style={{ gap: 8 * k }}>
        <T kind="label" numberOfLines={1} style={tiny}>{check.host}</T>
        <T kind="title" numberOfLines={2} style={small && { fontSize: 28 * k, lineHeight: 32 * k, letterSpacing: -0.8 * k }}>{headlineOf(check)}</T>
      </View>
      <View>
        <Slab lean={leanOf(check)} height={Math.min(height * (card ? 0.29 : 0.36), inner * 0.76)} still={card} />
        <View style={s.floor} />
        <T style={[s.figure, { fontSize, lineHeight: fontSize * 1.04, letterSpacing: -fontSize * 0.055 }]} numberOfLines={1}>{figure}</T>
        <View style={s.foot}>
          <T kind="label" style={tiny}>{unit}</T>
          {card ? (
            <View style={{ alignItems: 'flex-end' }}>
              <T kind="label" style={[tiny, { color: color.ink }]}>{APP_NAME}</T>
              <T kind="label" style={[tiny, { textTransform: 'none', letterSpacing: 0.2 }]}>{SHORT_LINK}</T>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  floor: { height: 2, backgroundColor: color.ink },
  figure: { fontFamily: face.heavy, color: color.ink, fontVariant: ['tabular-nums'], marginTop: 8 },
  foot: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },
});
