import { usePathname, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleProp, Switch, TextInput, TextInputProps, TextStyle, View, ViewStyle, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Ionicons } from '@expo/vector-icons';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useDesk, useLang, useTheme } from '@/ctx/Lang';
import { usePomodoro } from '@/ctx/Pomodoro';
import { fmtClock } from '@/lib/dates';
import { GrowBar, IN, OUT, SPRING, Tap, Tick, haptic } from '@/ui/motion';
import { Text, useFontFamily } from '@/ui/text';

export function notice(msg: string, title = '') {
  if (Platform.OS === 'web') window.alert(title ? `${title}\n${msg}` : msg);
  else Alert.alert(title, msg);
}

export function confirm(msg: string, onYes: () => void, yes = 'OK', no = 'Cancel') {
  if (Platform.OS === 'web') {
    if (window.confirm(msg)) onYes();
  } else Alert.alert('', msg, [{ text: no, style: 'cancel' }, { text: yes, style: 'destructive', onPress: onYes }]);
}

type TxtProps = { v?: 'h' | 'sub' | 'body' | 'muted' | 'small'; color?: string; style?: StyleProp<TextStyle>; children?: React.ReactNode; numberOfLines?: number; center?: boolean };
export function Txt({ v = 'body', color, style, children, numberOfLines, center }: TxtProps) {
  const c = useTheme();
  const { dir } = useLang();
  const base: TextStyle = {
    h: { fontSize: 22, fontWeight: '700' as const },
    sub: { fontSize: 17, fontWeight: '700' as const },
    body: { fontSize: 15 },
    muted: { fontSize: 13, color: c.muted },
    small: { fontSize: 11, color: c.muted },
  }[v];
  return (
    <Text numberOfLines={numberOfLines} style={[{ color: c.text, writingDirection: dir, textAlign: center ? 'center' : dir === 'rtl' ? 'right' : 'left' }, base, color ? { color } : null, style]}>
      {children}
    </Text>
  );
}

export const Row = ({ children, style, gap = 8, wrap }: { children?: React.ReactNode; style?: StyleProp<ViewStyle>; gap?: number; wrap?: boolean }) => (
  <View style={[{ flexDirection: 'row', alignItems: 'center', gap, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>{children}</View>
);

export function Card({ children, style, onPress }: { children?: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const c = useTheme();
  const desk = useDesk();
  // on the desktop workspace a card is a bordered block on white paper, not a raised phone tile
  const s: StyleProp<ViewStyle> = [{ backgroundColor: c.card, borderRadius: desk ? 8 : 14, padding: 14, gap: 8, ...(desk ? { borderWidth: 1, borderColor: c.border } : {}) }, style];
  return onPress ? <Tap onPress={onPress} give={0.985} style={s}>{children}</Tap> : <View style={s}>{children}</View>;
}

type BtnProps = { title: string; onPress?: () => void; kind?: 'primary' | 'ghost' | 'danger'; small?: boolean; disabled?: boolean; loading?: boolean; style?: StyleProp<ViewStyle> };
export function Btn({ title, onPress, kind = 'primary', small, disabled, loading, style }: BtnProps) {
  const c = useTheme();
  const bg = kind === 'primary' ? c.primary : kind === 'danger' ? c.danger : c.soft;
  const fg = kind === 'ghost' ? c.primary : kind === 'danger' ? '#fff' : c.onPrimary;
  const desk = useDesk();
  return (
    <Tap
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      feel={kind === 'ghost' ? 'none' : 'tap'}
      style={[
        { backgroundColor: bg, borderRadius: small ? 10 : 12, paddingVertical: small ? 7 : 13, paddingHorizontal: small ? 12 : 16, alignItems: 'center', justifyContent: 'center' },
        style,
        // desktop buttons are compact and as wide as their words, like Notion's and ClickUp's
        desk ? { borderRadius: 6, paddingVertical: small ? 5 : 7, paddingHorizontal: small ? 10 : 14, flexGrow: 0, flexShrink: 0, flexBasis: 'auto', alignSelf: 'flex-start' } : null,
      ]}>
      <View style={{ opacity: disabled ? 0.45 : 1 }}>
        {loading ? <ActivityIndicator color={fg} size="small" /> : <Text style={{ color: fg, fontWeight: desk ? '600' : '700', fontSize: desk ? 14 : small ? 12.5 : 15, textAlign: 'center' }}>{title}</Text>}
      </View>
    </Tap>
  );
}

export function IconBtn({ icon, onPress, label, disabled }: { icon: string; onPress?: () => void; label?: string; disabled?: boolean }) {
  return (
    <Tap onPress={onPress} disabled={disabled} give={0.85} hitSlop={6} accessibilityLabel={label ?? icon} accessibilityRole="button" style={{ padding: 6 }}>
      <Text style={{ fontSize: 17, opacity: disabled ? 0.35 : 1 }}>{icon}</Text>
    </Tap>
  );
}

// Tap-to-fill chips shown under a field, so most fields never need the keyboard.
export function Suggest({ items, onPick }: { items: string[]; onPick: (v: string) => void }) {
  const c = useTheme();
  if (!items.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }} style={{ flexGrow: 0 }}>
      {items.map((it) => (
        <Tap key={it} onPress={() => onPick(it)} feel="tick" give={0.94} accessibilityRole="button" style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: c.soft }}>
          <Text style={{ color: c.primary, fontSize: 13 }}>{it}</Text>
        </Tap>
      ))}
    </ScrollView>
  );
}

type InputProps = TextInputProps & { label?: string; error?: string; suggestions?: string[] };
export function Input({ label, error, style, suggestions, ...p }: InputProps) {
  const c = useTheme();
  const { dir } = useLang();
  const value = p.value ?? '';
  const fontFamily = useFontFamily();
  // long fields collect several picks; short ones are replaced by the pick
  const pick = (v: string) => p.onChangeText?.(p.multiline && value.trim() && !value.includes(v) ? `${value.trim()}، ${v}` : v);
  return (
    <View style={{ gap: 4 }}>
      {label ? <Txt v="muted">{label}</Txt> : null}
      <TextInput
        placeholderTextColor={c.muted}
        {...p}
        style={[
          { borderWidth: error ? 1 : 0, borderColor: c.danger, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, color: c.text, backgroundColor: c.card, fontSize: 14, textAlign: dir === 'rtl' ? 'right' : 'left', writingDirection: dir, fontFamily },
          p.multiline ? { minHeight: 84, textAlignVertical: 'top' } : null,
          style,
        ]}
      />
      {suggestions?.length ? <Suggest items={suggestions.filter((x) => x !== value)} onPick={pick} /> : null}
      {error ? <Txt v="small" color={c.danger}>{error}</Txt> : null}
    </View>
  );
}

export type Opt<V extends string = string> = { value: V; label: string };
export const opts = <V extends string>(o: Record<V, string>) => (Object.keys(o) as V[]).map((value) => ({ value, label: o[value] }));

export function Chips<V extends string>({ options, value, onChange, scroll }: { options: Opt<V>[]; value?: V | null; onChange: (v: V) => void; scroll?: boolean }) {
  const c = useTheme();
  const body = options.map((o) => {
    const on = o.value === value;
    return (
      <Tap key={o.value} onPress={() => onChange(o.value)} feel="tick" give={0.94} accessibilityRole="button" accessibilityState={{ selected: on }}
        style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: on ? c.text : c.soft }}>
        <Text style={{ color: on ? c.bg : c.text, fontSize: 13, fontWeight: on ? '700' : '600' }}>{o.label}</Text>
      </Tap>
    );
  });
  if (scroll) return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} style={{ flexGrow: 0 }}>{body}</ScrollView>;
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{body}</View>;
}

export function Progress({ value, color, height = 8 }: { value: number; color?: string; height?: number }) {
  const c = useTheme();
  return (
    <View style={{ height, backgroundColor: c.track, borderRadius: height, overflow: 'hidden' }} accessibilityRole="progressbar" accessibilityValue={{ now: Math.round(value), min: 0, max: 100 }}>
      <GrowBar value={value} color={color ?? c.primary} height={height} />
    </View>
  );
}

export function Badge({ text, color }: { text: string; color?: string }) {
  const c = useTheme();
  return (
    <View style={{ backgroundColor: color ? color + '26' : c.soft, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
      <Text style={{ fontSize: 11.5, fontWeight: '600', color: color ?? c.muted }}>{text}</Text>
    </View>
  );
}

export function Empty({ icon = '📭', text }: { icon?: string; text: string }) {
  return (
    <View style={{ alignItems: 'center', padding: 28, gap: 8 }}>
      <Text style={{ fontSize: 38 }}>{icon}</Text>
      <Txt v="muted" center>{text}</Txt>
    </View>
  );
}

export function Loading() {
  const c = useTheme();
  return (
    <View style={{ padding: 32, alignItems: 'center' }}>
      <ActivityIndicator color={c.primary} size="large" />
    </View>
  );
}

export function Stat({ label, value, icon }: { label: string; value: string | number; icon?: string }) {
  return (
    <Card style={{ flexGrow: 1, flexBasis: '45%', gap: 2 }}>
      <Txt v="small">{icon ? `${icon} ` : ''}{label}</Txt>
      <Txt v="h">{value}</Txt>
    </Card>
  );
}

export function Check({ on, onPress, disabled, round }: { on: boolean; onPress?: () => void; disabled?: boolean; round?: boolean }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress && (() => { haptic.tick(); onPress(); })} disabled={disabled} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled }} style={{ opacity: disabled ? 0.4 : 1 }}>
      <Tick on={on} color={c.success} off={c.border} size={round ? 34 : 24} radius={round ? 17 : 7}>
        <Ionicons name="checkmark" size={round ? 20 : 15} color="#fff" />
      </Tick>
    </Pressable>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const c = useTheme();
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Txt style={{ flex: 1 }}>{label}</Txt>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: c.primary, false: c.track }} />
    </Row>
  );
}

export function Section({ title, right, children }: { title: string; right?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Txt v="sub" style={{ flex: 1 }}>{title}</Txt>
        {right}
      </Row>
      {children}
    </View>
  );
}

// A bottom sheet: it rises under the dimmed screen and is pushed back down by its handle, the dimmed
// area or the back button. Modals render outside the app root, so the reading direction is set again here.
export function Sheet({ visible, onClose, title, children, footer }: { visible: boolean; onClose: () => void; title?: string; children?: React.ReactNode; footer?: React.ReactNode }) {
  const c = useTheme();
  const { dir, t } = useLang();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // stays mounted through the way out, and keeps showing what it held while it leaves
  const [mounted, setMounted] = useState(visible);
  const held = React.useRef({ title, children, footer });
  if (visible) held.current = { title, children, footer };
  const up = useSharedValue(0);
  const drag = useSharedValue(0);
  useEffect(() => {
    if (visible) {
      setMounted(true);
      drag.value = 0;
      up.value = withTiming(1, { duration: 340, easing: OUT });
    } else if (mounted) {
      up.value = withTiming(0, { duration: 200, easing: IN }, (done) => done && runOnJS(setMounted)(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const pan = Gesture.Pan()
    .onUpdate((e) => { drag.value = Math.max(0, e.translationY); })
    .onEnd((e) => {
      if (e.translationY > 110 || e.velocityY > 900) runOnJS(onClose)();
      else drag.value = withSpring(0, SPRING);
    });
  const dim = useAnimatedStyle(() => ({ opacity: up.value }));
  const body = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - up.value) * height * 0.9 + drag.value }] }), [height]);
  if (!mounted && !visible) return null;
  const shown = held.current;
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(8,10,16,0.5)' }, dim]} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel={t.c.close} />
          <Animated.View style={[{ backgroundColor: c.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: height * 0.9, paddingBottom: insets.bottom + 8, direction: dir, width: '100%', maxWidth: 720, alignSelf: 'center' }, body]}>
            <GestureDetector gesture={pan}>
              <View style={{ paddingTop: 8, paddingBottom: 10, paddingHorizontal: 14, gap: 8 }}>
                <View style={{ width: 38, height: 4, borderRadius: 2, backgroundColor: c.border, alignSelf: 'center' }} />
                <Row style={{ justifyContent: 'space-between' }}>
                  <Txt v="sub" style={{ flex: 1 }}>{shown.title}</Txt>
                  <Tap onPress={onClose} give={0.85} hitSlop={10} accessibilityRole="button" accessibilityLabel={t.c.close} style={{ padding: 4 }}><Ionicons name="close" size={22} color={c.muted} /></Tap>
                </Row>
              </View>
            </GestureDetector>
            <ScrollView contentContainerStyle={{ padding: 14, paddingTop: 4, gap: 12 }} keyboardShouldPersistTaps="handled">{shown.children}</ScrollView>
            {shown.footer ? <View style={{ paddingHorizontal: 14, paddingTop: 8 }}>{shown.footer}</View> : null}
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

// Shown on every screen but the pomodoro one while a session is running.
export function PomodoroBar() {
  const c = useTheme();
  const { t } = useLang();
  const { session, remainingMs } = usePomodoro();
  const path = usePathname();
  const router = useRouter();
  const desk = useDesk();
  // on the desktop the top bar carries the timer, except on the tasks home, which has no top bar
  if (!session || path === '/pomodoro' || (desk && path !== '/')) return null;
  return (
    <Pressable onPress={() => router.push('/pomodoro')} accessibilityRole="button" style={{ backgroundColor: session.phase === 'focus' ? c.primary : c.success, paddingHorizontal: 14, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={{ fontSize: 16 }}>{session.phase === 'focus' ? '🎯' : '⏸'}</Text>
      <Text numberOfLines={1} style={{ color: '#fff', flex: 1, fontWeight: '600' }}>{session.subTasks[session.step] ?? session.taskTitle}</Text>
      <Text style={{ color: '#fff', fontVariant: ['tabular-nums'], fontWeight: '700' }}>{fmtClock(remainingMs)}</Text>
      <Text style={{ color: '#fff', fontSize: 12 }}>{session.paused ? t.pomo.paused : session.phase === 'focus' ? t.pomo.focus : t.pomo.break}</Text>
    </Pressable>
  );
}

export function Screen({ children, scroll = true, fab, scrollRef }: { children?: React.ReactNode; scroll?: boolean; fab?: React.ReactNode; scrollRef?: React.Ref<ScrollView> }) {
  const c = useTheme();
  const { dir } = useLang();
  const { width } = useWindowDimensions();
  const desk = useDesk();
  // tablets get a centred column instead of edge-to-edge rows; the desktop workspace a Notion-width page
  const inner: ViewStyle = { padding: 16, gap: 16, width: '100%', maxWidth: desk ? 1280 : 900, alignSelf: 'center', paddingBottom: fab ? 96 : 28, paddingHorizontal: desk ? 28 : width >= 768 ? 24 : 16 };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, direction: dir }}>
      <PomodoroBar />
      {scroll ? <ScrollView ref={scrollRef} contentContainerStyle={inner} keyboardShouldPersistTaps="handled">{children}</ScrollView> : <View style={[inner, { flex: 1 }]}>{children}</View>}
      {fab}
    </View>
  );
}

export function Fab({ icon = '+', onPress, label }: { icon?: string; onPress: () => void; label: string }) {
  const c = useTheme();
  return (
    <Tap onPress={onPress} feel="tap" give={0.9} accessibilityRole="button" accessibilityLabel={label}
      style={{ position: 'absolute', bottom: 22, end: 22, width: 56, height: 56, borderRadius: 28, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', elevation: 5, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } }}>
      <Text style={{ color: c.onPrimary, fontSize: 28, lineHeight: 30 }}>{icon}</Text>
    </Tap>
  );
}

export function Tabs<V extends string>({ options, value, onChange }: { options: Opt<V>[]; value: V; onChange: (v: V) => void }) {
  return <Chips options={options} value={value} onChange={onChange} scroll />;
}
