import { usePathname, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type TextInputProps, type TextProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { APP_NAME } from '@/lib/config';
import { useProject } from '@/lib/project';
import { daysLeft } from '@/lib/words';

export const color = { ground: '#1B1229', ink: '#F6F2FB', dim: '#AFA3C7', line: '#3A2C55', action: '#FF5CC0', violet: '#7C5CFF', lime: '#A8E628', amber: '#FFC21A', black: '#000000' };
export const face = { regular: 'Archivo_400Regular', medium: 'Archivo_600SemiBold', heavy: 'Archivo_800ExtraBold', display: 'BowlbyOne_400Regular' };

type Kind = 'label' | 'body' | 'strong' | 'title' | 'figure';
export function T({ kind = 'body', dim, style, ...rest }: TextProps & { kind?: Kind; dim?: boolean }) {
  return <Text {...rest} style={[type[kind], dim && { color: color.dim }, style]} />;
}

const PLACES = [['/issues', 'Issues'], ['/performance', 'Speed'], ['/logs', 'Logs'], ['/monitors', 'Uptime'], ['/alerts', 'Alerts'], ['/projects', 'Apps'], ['/settings', 'Settings']] as const;
/** Which menu entry each detail screen belongs to. */
const HOME: Record<string, string> = { issue: '/issues', watch: '/monitors', check: '/monitors', history: '/monitors', result: '/monitors', share: '/monitors', again: '/monitors', versus: '/monitors', breakdown: '/monitors', install: '/projects', paywall: '/settings', signin: '/settings' };

/** Desktop layout starts here. */
export const useWide = () => useWindowDimensions().width >= 960;
// Keeps the action in view while a long page scrolls. Browser only.
const sticky = Platform.OS === 'web' ? ({ position: 'sticky', top: 40 } as object) : null;

type ScreenProps = {
  children: ReactNode;
  footer?: ReactNode;
  back?: boolean;
  right?: ReactNode;
  /** Sits under the content on a phone and beside it on a desktop. */
  side?: ReactNode;
  /** On a desktop, keeps the action directly under the content. */
  stacked?: boolean;
};

export function Screen({ children, footer, back = true, right, side, stacked }: ScreenProps) {
  const inset = useSafeAreaInsets();
  const router = useRouter();
  const path = usePathname();
  const wide = useWide();
  const { height } = useWindowDimensions();
  const { me } = useProject();
  if (wide) {
    const root = path.split('/')[1];
    const here = HOME[root] ?? (PLACES.some(([to]) => to === path) ? path : '');
    const action = footer ? <View style={s.wideAction}>{footer}</View> : null;
    return (
      <View style={s.ground}>
        <View style={s.nav} role="navigation">
          <Pressable accessibilityRole="link" accessibilityLabel="Eureka, home" onPress={() => router.navigate('/issues')} style={s.brand}>
            <Mark />
            <T kind="strong" style={{ fontFamily: face.display, fontSize: 20 }}>{APP_NAME}</T>
          </Pressable>
          <View style={s.links}>
            {PLACES.map(([to, label]) => <Quiet key={to} label={label} selected={to === here} onPress={() => router.navigate(to)} />)}
            {me && !me.paid ? <Pill label={me.pro ? `${daysLeft(me.trialUntil!)} left` : me.trialUntil ? 'Choose a plan' : 'Free trial'} onPress={() => router.navigate('/paywall')} /> : null}
          </View>
        </View>
        <ScrollView style={s.wideScroll} contentContainerStyle={s.wideBody} keyboardShouldPersistTaps="handled">
          <View style={s.wideMain}>{children}{stacked ? action : null}</View>
          {stacked ? null : (
            <View style={[s.wideSide, sticky, { height: Math.max(height - 184, 320) }]}>
              <View style={{ alignItems: 'flex-end' }}>{right}</View>
              <View style={{ gap: 32 }}>{side}{action}</View>
            </View>
          )}
        </ScrollView>
      </View>
    );
  }
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.ground}>
      <View style={[s.column, { paddingTop: inset.top + 8, paddingBottom: Math.max(inset.bottom, 24) }]}>
        <View style={s.bar}>
          {back ? <Quiet label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/issues'))} /> : <View />}
          {right}
        </View>
        <ScrollView style={s.fill} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {children}
          {side}
        </ScrollView>
        {footer ? <View style={s.footer}>{footer}</View> : null}
      </View>
    </KeyboardAvoidingView>
  );
}

/** A light bulb over water: the moment the answer arrives. */
export function Mark() {
  return (
    <View style={s.mark}>
      <View style={s.bulb} />
      <View style={s.water} />
    </View>
  );
}

function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.pill, pressed && { transform: [{ translateY: 2 }] }]}>
      <Text style={s.pillText}>{label}</Text>
    </Pressable>
  );
}

/** The one accented element. At most one on a screen. */
export function Primary({ label, onPress, busy, disabled }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean }) {
  const off = busy || disabled;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress}
      style={({ pressed }) => [s.primary, pressed && s.pushed, off && { opacity: 0.6 }]}>
      {busy ? <ActivityIndicator color={color.black} accessibilityLabel={label} /> : <Text style={s.primaryText}>{label}</Text>}
    </Pressable>
  );
}

export function Quiet({ label, onPress, selected }: { label: string; onPress: () => void; selected?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!selected }} onPress={onPress} hitSlop={8} style={({ pressed }) => [s.quiet, pressed && { opacity: 0.5 }]}>
      <T kind="label" style={selected === false ? undefined : { color: color.ink }}>{label}</T>
    </Pressable>
  );
}

export function Row({ title, detail, value, onPress }: { title: string; detail?: string | null; value?: string; onPress?: () => void }) {
  const inner = (
    <>
      <View style={s.fill}>
        <T kind="strong" numberOfLines={1}>{title}</T>
        {detail ? <T dim numberOfLines={2}>{detail}</T> : null}
      </View>
      {value ? <T kind="strong" style={s.value}>{value}</T> : null}
    </>
  );
  if (!onPress) return <View style={s.row}>{inner}</View>;
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.row, pressed && { opacity: 0.5 }]}>{inner}</Pressable>;
}

export function Field({ label, ...rest }: TextInputProps & { label: string }) {
  return (
    <View style={s.field}>
      <T kind="label">{label}</T>
      <TextInput accessibilityLabel={label} placeholderTextColor={color.dim} selectionColor={color.ink} autoCorrect={false} style={[s.input, noRing]} {...rest} />
    </View>
  );
}

export function Choice<V extends string | number>({ label, options, value, onChange }: { label: string; options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <View style={s.field}>
      <T kind="label">{label}</T>
      <View style={s.choices} accessibilityRole="radiogroup">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(o.value)} style={[s.choice, on && { backgroundColor: color.lime, borderColor: color.lime }]}>
              <T kind="strong" style={on ? { color: color.black } : undefined}>{o.label}</T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Section({ label, children }: { label: string; children: ReactNode }) {
  return <View style={s.section}><T kind="label" accessibilityRole="header">{label}</T>{children}</View>;
}

/** Loading and failure states shared by every screen that fetches. */
export function Waiting({ error, retry }: { error: string | null; retry: () => void }) {
  return (
    <Screen footer={error ? <Primary label="Try again" onPress={retry} /> : null}>
      {error ? <T kind="title">{error}</T> : <T dim accessibilityLiveRegion="polite">Loading</T>}
    </Screen>
  );
}

// The underline marks the field, so the browser's own focus ring is turned off.
const noRing = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

const type = StyleSheet.create({
  label: { fontFamily: face.medium, fontSize: 12, lineHeight: 16, letterSpacing: 1.8, textTransform: 'uppercase', color: color.dim },
  body: { fontFamily: face.regular, fontSize: 16, lineHeight: 24, color: color.ink },
  strong: { fontFamily: face.medium, fontSize: 17, lineHeight: 24, color: color.ink },
  title: { fontFamily: face.heavy, fontSize: 40, lineHeight: 46, letterSpacing: -1, color: color.ink },
  figure: { fontFamily: face.heavy, fontSize: 96, lineHeight: 104, letterSpacing: -5, color: color.ink, fontVariant: ['tabular-nums'] },
});
const s = StyleSheet.create({
  ground: { flex: 1, backgroundColor: color.ground, alignItems: 'center' },
  column: { flex: 1, width: '100%', maxWidth: 520, paddingHorizontal: 24 },
  nav: { width: '100%', maxWidth: 1240, height: 88, paddingHorizontal: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  mark: { width: 28, height: 28, borderRadius: 14, backgroundColor: color.violet, overflow: 'hidden', alignItems: 'center' },
  bulb: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.amber, marginTop: 5 },
  water: { position: 'absolute', bottom: 0, width: 28, height: 11, backgroundColor: color.lime },
  pill: { minHeight: 32, paddingHorizontal: 16, borderRadius: 999, backgroundColor: color.amber, justifyContent: 'center' },
  pillText: { fontFamily: face.medium, fontSize: 14, color: color.black },
  links: { flexDirection: 'row', alignItems: 'center', gap: 28 },
  wideScroll: { flex: 1, width: '100%' },
  wideBody: { flexGrow: 1, width: '100%', maxWidth: 1240, alignSelf: 'center', paddingHorizontal: 48, paddingTop: 40, paddingBottom: 56, flexDirection: 'row', gap: 96 },
  wideMain: { flex: 1, minWidth: 0, gap: 40 },
  wideSide: { width: 336, justifyContent: 'space-between', gap: 40 },
  wideAction: { width: '100%', maxWidth: 336, gap: 8 },
  fill: { flex: 1 },
  bar: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  scroll: { flexGrow: 1, paddingTop: 24, paddingBottom: 32, gap: 32 },
  footer: { paddingTop: 16, gap: 8 },
  primary: { height: 60, marginRight: 6, marginBottom: 6, borderRadius: 999, borderWidth: 2, borderColor: color.black, backgroundColor: color.action, alignItems: 'center', justifyContent: 'center', boxShadow: `6px 6px 0 ${color.violet}` },
  // The button is pushed down into its own shadow.
  pushed: { transform: [{ translateX: 6 }, { translateY: 6 }], boxShadow: `0px 0px 0 ${color.violet}` },
  primaryText: { fontFamily: face.heavy, fontSize: 18, letterSpacing: 0.2, color: color.black },
  quiet: { minHeight: 48, justifyContent: 'center' },
  row: { minHeight: 72, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 16, borderBottomWidth: 1, borderColor: color.line },
  value: { fontVariant: ['tabular-nums'] },
  field: { gap: 8 },
  input: { minHeight: 56, fontFamily: face.medium, fontSize: 24, color: color.ink, borderBottomWidth: 2, borderColor: color.ink, paddingVertical: 8 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 48, minWidth: 48, paddingHorizontal: 16, borderRadius: 999, borderWidth: 2, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 8 },
});
