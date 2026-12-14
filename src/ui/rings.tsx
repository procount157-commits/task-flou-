import React from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useLang, useTheme } from '@/ctx/Lang';
import { Tap } from '@/ui/motion';
import { Text } from '@/ui/text';

export type Ring = { label: string; value: number; goal: number; unit?: string; color: string };

// the day at a glance: three nested rings that close as the day fills, with the numbers beside them
export function DayRings({ rings, onPress }: { rings: Ring[]; onPress?: () => void }) {
  const c = useTheme();
  const { dir } = useLang();
  const size = 112;
  const stroke = 12;
  const gap = 2;
  return (
    <Tap onPress={onPress} give={0.985} accessibilityRole="button" style={{ backgroundColor: c.card, borderRadius: 16, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 18, direction: dir }}>
      <Svg width={size} height={size}>
        {rings.map((r, i) => {
          const rad = size / 2 - stroke / 2 - i * (stroke + gap);
          const len = 2 * Math.PI * rad;
          const p = r.goal > 0 ? Math.min(1, r.value / r.goal) : 0;
          return (
            <React.Fragment key={r.label}>
              <Circle cx={size / 2} cy={size / 2} r={rad} stroke={r.color} strokeOpacity={0.22} strokeWidth={stroke} fill="none" />
              {p > 0 ? (
                <Circle cx={size / 2} cy={size / 2} r={rad} stroke={r.color} strokeWidth={stroke} fill="none" strokeLinecap="round"
                  strokeDasharray={`${len} ${len}`} strokeDashoffset={len * (1 - p)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
              ) : null}
            </React.Fragment>
          );
        })}
      </Svg>
      <View style={{ flex: 1, gap: 6 }}>
        {rings.map((r) => (
          <View key={r.label}>
            <Text style={{ color: r.color, fontSize: 13, fontWeight: '700', textAlign: dir === 'rtl' ? 'right' : 'left' }}>{r.label}</Text>
            <Text style={{ color: c.text, fontSize: 20, fontWeight: '700', lineHeight: 26, textAlign: dir === 'rtl' ? 'right' : 'left' }}>
              {r.value}
              <Text style={{ color: c.muted, fontSize: 14, fontWeight: '600' }}>{r.unit ? ` ${r.unit}` : `/${r.goal}`}</Text>
            </Text>
          </View>
        ))}
      </View>
    </Tap>
  );
}
