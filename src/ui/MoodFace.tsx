import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { MOOD_COLORS, MOOD_ORDER, MoodKey } from '@/core/journal';
import { useLang, useTheme } from '@/ctx/Lang';
import { SPRING, Tap } from '@/ui/motion';
import { Text } from '@/ui/text';

/** One drawn face for every mood: the same eyes, a mouth that bends from sorrow to joy. */
export function MoodFace({ mood, size = 40, muted }: { mood: MoodKey; size?: number; muted?: string }) {
  const bend = (MOOD_ORDER.indexOf(mood) - 2) * 5;
  const fill = muted ?? MOOD_COLORS[mood];
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Circle cx={24} cy={24} r={23} fill={fill} />
      <Circle cx={16.5} cy={20} r={2.8} fill="#fff" />
      <Circle cx={31.5} cy={20} r={2.8} fill="#fff" />
      <Path d={`M14.5 ${32 - bend / 2.6} Q24 ${32 + bend} 33.5 ${32 - bend / 2.6}`} stroke="#fff" strokeWidth={3} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

function Choice({ mood, on, any, onPress, label }: { mood: MoodKey; on: boolean; any: boolean; onPress: () => void; label: string }) {
  const c = useTheme();
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    v.value = withSpring(on ? 1 : 0, SPRING);
  }, [on, v]);
  const s = useAnimatedStyle(() => ({ transform: [{ scale: 1 + v.value * 0.18 }, { translateY: -v.value * 3 }] }));
  return (
    <Tap onPress={onPress} feel="tick" give={0.9} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={label} style={{ flex: 1, alignItems: 'center', gap: 7, paddingVertical: 6 }}>
      <Animated.View style={s}><MoodFace mood={mood} size={42} muted={any && !on ? c.border : undefined} /></Animated.View>
      <Text style={{ fontSize: 12, color: on ? c.text : c.muted, fontWeight: on ? '700' : '400' }}>{label}</Text>
    </Tap>
  );
}

export function MoodRow({ value, onChange }: { value?: MoodKey; onChange: (m: MoodKey) => void }) {
  const { t, dir } = useLang();
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', direction: dir }}>
      {MOOD_ORDER.map((m) => <Choice key={m} mood={m} on={m === value} any={!!value} onPress={() => onChange(m)} label={t.mood[m]} />)}
    </View>
  );
}
