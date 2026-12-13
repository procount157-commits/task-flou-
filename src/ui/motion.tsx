import * as Haptics from 'expo-haptics';
import React, { useEffect, useState } from 'react';
import { GestureResponderEvent, Platform, Pressable, PressableProps, StyleProp, View, ViewStyle } from 'react-native';
import Animated, { Easing, interpolateColor, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { useLang, useTheme } from '@/ctx/Lang';
import { Text } from '@/ui/text';

// One motion language for the whole app: things arrive decelerating, leave faster than they came, and
// anything pressed gives way under the finger. Reanimated follows the phone's reduce-motion setting.
export const OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const IN = Easing.bezier(0.5, 0, 0.75, 0);
export const SPRING = { damping: 22, stiffness: 260, mass: 0.8 } as const;

const native = Platform.OS !== 'web';
export const haptic = {
  tick: () => native && Haptics.selectionAsync().catch(() => {}),
  tap: () => native && Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  firm: () => native && Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}),
  good: () => native && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  bad: () => native && Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};

const APressable = Animated.createAnimatedComponent(Pressable);
type TapProps = Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; children?: React.ReactNode; give?: number; feel?: 'tick' | 'tap' | 'none' };

/** A pressable that gives under the finger and springs back. `give` is how small it gets. */
export function Tap({ style, give = 0.97, feel = 'none', onPress, onPressIn, onPressOut, children, ...p }: TapProps) {
  const held = useSharedValue(0);
  const s = useAnimatedStyle(() => ({ transform: [{ scale: 1 - held.value * (1 - give) }], opacity: 1 - held.value * 0.12 }));
  return (
    <APressable
      {...p}
      onPressIn={(e: GestureResponderEvent) => { held.value = withTiming(1, { duration: 90 }); onPressIn?.(e); }}
      onPressOut={(e: GestureResponderEvent) => { held.value = withSpring(0, SPRING); onPressOut?.(e); }}
      onPress={onPress ? (e: GestureResponderEvent) => { if (feel !== 'none') haptic[feel](); onPress(e); } : undefined}
      style={[style, s]}>
      {children}
    </APressable>
  );
}

/** A bar that grows to its value instead of jumping. */
export function GrowBar({ value, color, height }: { value: number; color: string; height: number }) {
  const v = useSharedValue(0);
  const target = Math.max(0, Math.min(100, value));
  useEffect(() => {
    v.value = withTiming(target, { duration: 520, easing: OUT });
  }, [target, v]);
  const s = useAnimatedStyle(() => ({ width: `${v.value}%` }));
  return <Animated.View style={[{ height, backgroundColor: color, borderRadius: height }, s]} />;
}

/** Choices in one track, with a thumb that slides to the chosen one. */
export function Segmented<V extends string>({ options, value, onChange }: { options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  const c = useTheme();
  const { dir } = useLang();
  const [w, setW] = useState(0);
  const i = Math.max(0, options.findIndex((o) => o.value === value));
  const cell = (w - 6) / options.length;
  const x = useSharedValue(i);
  useEffect(() => {
    x.value = withSpring(i, SPRING);
  }, [i, x]);
  // the thumb is placed physically, so its travel is mirrored by hand in a right-to-left track
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: (dir === 'rtl' ? -1 : 1) * x.value * cell }] }), [cell, dir]);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityRole="tablist" style={{ flexDirection: 'row', direction: dir, backgroundColor: c.track, borderRadius: 12, padding: 3 }}>
      {w ? <Animated.View style={[{ position: 'absolute', top: 3, bottom: 3, [dir === 'rtl' ? 'right' : 'left']: 3, width: cell, borderRadius: 10, backgroundColor: c.card, elevation: 2, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } }, thumb]} /> : null}
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => { haptic.tick(); onChange(o.value); }} accessibilityRole="tab" accessibilityState={{ selected: o.value === value }} style={{ flex: 1, paddingVertical: 9, alignItems: 'center' }}>
          <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: o.value === value ? '700' : '400', color: o.value === value ? c.text : c.muted }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** The fill of a check box: colour floods in and the box kicks once as it is ticked. */
export function Tick({ on, color, off, size, radius, children }: { on: boolean; color: string; off: string; size: number; radius: number; children?: React.ReactNode }) {
  const v = useSharedValue(on ? 1 : 0);
  const kick = useSharedValue(1);
  const first = React.useRef(true);
  useEffect(() => {
    v.value = withTiming(on ? 1 : 0, { duration: on ? 200 : 120, easing: OUT });
    if (!first.current && on) kick.value = withSequence(withTiming(1.22, { duration: 110 }), withSpring(1, SPRING));
    first.current = false;
  }, [on, v, kick]);
  const box = useAnimatedStyle(() => ({ transform: [{ scale: kick.value }], borderColor: interpolateColor(v.value, [0, 1], [off, color]), backgroundColor: interpolateColor(v.value, [0, 1], [`${color}00`, color]) }), [color, off]);
  const mark = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ scale: 0.4 + v.value * 0.6 }] }));
  return (
    <Animated.View style={[{ width: size, height: size, borderRadius: radius, borderWidth: 2, alignItems: 'center', justifyContent: 'center' }, box]}>
      <Animated.View style={mark}>{children}</Animated.View>
    </Animated.View>
  );
}
