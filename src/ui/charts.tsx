import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Path, Polyline } from 'react-native-svg';

import { Progress, Row, Txt } from './kit';
import { useLang, useTheme } from '@/ctx/Lang';
import { Text } from '@/ui/text';

export type Point = { label: string; value: number; value2?: number; color?: string };

// Vertical bars; value2, when given, is drawn behind as the "total" each bar is measured against.
export function BarChart({ data, height = 130, max, suffix = '' }: { data: Point[]; height?: number; max?: number; suffix?: string }) {
  const c = useTheme();
  const top = max ?? Math.max(1, ...data.map((d) => Math.max(d.value, d.value2 ?? 0)));
  const dense = data.length > 14;
  return (
    <View style={{ direction: 'ltr' }}>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: dense ? 1 : 3 }}>
        {data.map((d, i) => (
          <View key={i} style={{ flex: 1, height, justifyContent: 'flex-end', alignItems: 'center' }}>
            {!dense && d.value > 0 ? <Text style={{ fontSize: 9, color: c.muted }}>{d.value}{suffix}</Text> : null}
            <View style={{ width: '100%', height: `${((d.value2 ?? d.value) / top) * 82}%`, backgroundColor: d.value2 !== undefined ? c.track : 'transparent', borderRadius: 3, justifyContent: 'flex-end' }}>
              <View style={{ width: '100%', height: d.value2 !== undefined ? `${d.value2 ? (d.value / d.value2) * 100 : 0}%` : '100%', backgroundColor: d.color ?? c.primary, borderRadius: 3 }} />
            </View>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: dense ? 1 : 3, marginTop: 4 }}>
        {data.map((d, i) => (
          <Text key={i} numberOfLines={1} style={{ flex: 1, textAlign: 'center', fontSize: 9, color: c.muted }}>{dense && i % 5 ? '' : d.label}</Text>
        ))}
      </View>
    </View>
  );
}

export function LineChart({ data, height = 130, max, color }: { data: Point[]; height?: number; max?: number; color?: string }) {
  const c = useTheme();
  const [w, setW] = useState(0);
  const values = data.map((d) => d.value);
  const hi = max ?? Math.max(1, ...values);
  const lo = Math.min(0, ...values);
  const pad = 8;
  const x = (i: number) => pad + (data.length > 1 ? (i / (data.length - 1)) * (w - pad * 2) : (w - pad * 2) / 2);
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo || 1)) * (height - pad * 2);
  const stroke = color ?? c.primary;
  return (
    <View style={{ direction: 'ltr' }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Svg width={w} height={height}>
          {lo < 0 ? <Path d={`M${pad} ${y(0)} H${w - pad}`} stroke={c.border} strokeWidth={1} /> : null}
          <Polyline points={data.map((d, i) => `${x(i)},${y(d.value)}`).join(' ')} fill="none" stroke={stroke} strokeWidth={2.5} strokeLinejoin="round" />
          {data.length <= 16 ? data.map((d, i) => <Circle key={i} cx={x(i)} cy={y(d.value)} r={3} fill={stroke} />) : null}
        </Svg>
      ) : <View style={{ height }} />}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: pad }}>
        {data.map((d, i) => (
          <Text key={i} style={{ fontSize: 9, color: c.muted }}>{data.length > 8 && i % Math.ceil(data.length / 7) ? '' : d.label}</Text>
        ))}
      </View>
    </View>
  );
}

export function PieChart({ data, size = 130, unit = '' }: { data: Point[]; size?: number; unit?: string }) {
  const c = useTheme();
  const slices = data.filter((d) => d.value > 0);
  const total = slices.reduce((s, d) => s + d.value, 0);
  const r = size / 2;
  let angle = -Math.PI / 2;
  const arcs = slices.map((d) => {
    const sweep = (d.value / total) * Math.PI * 2;
    const a0 = angle;
    angle += sweep;
    const p = (a: number) => `${r + r * Math.cos(a)} ${r + r * Math.sin(a)}`;
    return { d, path: `M${r} ${r} L${p(a0)} A${r} ${r} 0 ${sweep > Math.PI ? 1 : 0} 1 ${p(a0 + sweep)} Z` };
  });
  if (!total) return null;
  return (
    <Row gap={14} style={{ alignItems: 'center' }}>
      <Svg width={size} height={size}>
        {arcs.length === 1 ? <Circle cx={r} cy={r} r={r} fill={arcs[0].d.color ?? c.primary} /> : arcs.map((a, i) => <Path key={i} d={a.path} fill={a.d.color ?? c.primary} stroke={c.card} strokeWidth={1.5} />)}
      </Svg>
      <View style={{ flex: 1, gap: 4 }}>
        {slices.map((d, i) => (
          <Row key={i} gap={6}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: d.color ?? c.primary }} />
            <Txt v="small" style={{ flex: 1 }} color={c.text}>{d.label}</Txt>
            <Txt v="small">{Math.round(d.value * 100) / 100}{unit} · {Math.round((d.value / total) * 100)}%</Txt>
          </Row>
        ))}
      </View>
    </Row>
  );
}

export function HBars({ data, suffix = '%' }: { data: Point[]; suffix?: string }) {
  return (
    <View style={{ gap: 8 }}>
      {data.map((d, i) => (
        <View key={i} style={{ gap: 3 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt v="muted" style={{ flex: 1 }} numberOfLines={1}>{d.label}</Txt>
            <Txt v="muted">{d.value}{suffix}</Txt>
          </Row>
          <Progress value={d.value} color={d.color} />
        </View>
      ))}
    </View>
  );
}

// A labelled progress bar: what it measures, "done / total" and the percentage, over an animated bar.
export function ProgressStrip({ label, done, total, color, unit = '', icon }: { label: string; done: number; total: number; color?: string; unit?: string; icon?: string }) {
  const c = useTheme();
  const { dir } = useLang();
  const value = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const full = total > 0 && done >= total;
  return (
    <View style={{ gap: 6, direction: dir }} accessibilityLabel={`${label} ${done}/${total}`}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
        <Text style={{ flex: 1, color: c.text, fontSize: 14, fontWeight: '600', textAlign: dir === 'rtl' ? 'right' : 'left' }}>{icon ? `${icon} ` : ''}{label}</Text>
        <Text style={{ color: c.muted, fontSize: 12.5 }}>{done}/{total}{unit ? ` ${unit}` : ''}</Text>
        <Text style={{ color: full ? c.success : color ?? c.primary, fontSize: 13, fontWeight: '700', minWidth: 38, textAlign: 'right' }}>{full ? '✓ ' : ''}{value}%</Text>
      </View>
      <View style={{ direction: dir }}><Progress value={value} color={full ? c.success : color} height={8} /></View>
    </View>
  );
}

// Several lines on one grid, each with its own colour and a legend underneath (0–100 by default).
export function MultiLine({ series, labels, height = 150, max = 100 }: { series: { name: string; color: string; values: number[] }[]; labels: string[]; height?: number; max?: number }) {
  const c = useTheme();
  const [w, setW] = useState(0);
  const pad = 10;
  const n = labels.length;
  const x = (i: number) => pad + (n > 1 ? (i / (n - 1)) * (w - pad * 2) : (w - pad * 2) / 2);
  const y = (v: number) => pad + (1 - Math.min(v, max) / max) * (height - pad * 2);
  return (
    <View style={{ direction: 'ltr', gap: 6 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Svg width={w} height={height}>
          {[0, 0.5, 1].map((g) => <Path key={g} d={`M${pad} ${y(g * max)} H${w - pad}`} stroke={c.border} strokeWidth={1} strokeDasharray={g ? '3 4' : undefined} />)}
          {series.map((s) => (
            <React.Fragment key={s.name}>
              <Polyline points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              {n <= 16 ? s.values.map((v, i) => <Circle key={i} cx={x(i)} cy={y(v)} r={2.8} fill={s.color} />) : null}
            </React.Fragment>
          ))}
        </Svg>
      ) : <View style={{ height }} />}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: pad }}>
        {labels.map((l, i) => <Text key={i} style={{ fontSize: 9, color: c.muted }}>{n > 8 && i % Math.ceil(n / 7) ? '' : l}</Text>)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 14 }}>
        {series.map((s) => (
          <View key={s.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: s.color }} />
            <Text style={{ fontSize: 12, color: c.muted }}>{s.name}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

// A calendar of squares, one per day in week columns, shaded by that day's score (0–100) — the year-at-a-glance view.
export function Heatmap({ days, color, less, more, onPick }: { days: { date: string; score: number }[]; color?: string; less: string; more: string; onPick?: (date: string) => void }) {
  const c = useTheme();
  const tint = color ?? c.success;
  const [w, setW] = useState(0);
  // pad the start so each column runs Sunday → Saturday
  const first = days.length ? new Date(`${days[0].date}T12:00:00`).getDay() : 0;
  const cells: ({ date: string; score: number } | null)[] = [...Array(first).fill(null), ...days];
  const cols = Math.ceil(cells.length / 7);
  const gap = 3;
  const size = w ? Math.max(8, Math.min(18, Math.floor((w - gap * (cols - 1)) / cols))) : 12;
  const shade = (s: number) => (s <= 0 ? c.track : `${tint}${['55', '88', 'bb', 'ff'][Math.min(3, Math.floor(s / 26))]}`);
  return (
    <View style={{ direction: 'ltr', gap: 8 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <View style={{ flexDirection: 'row', gap }}>
        {Array.from({ length: cols }, (_, ci) => (
          <View key={ci} style={{ gap }}>
            {cells.slice(ci * 7, ci * 7 + 7).map((d, ri) => d ? (
              <Pressable key={ri} onPress={onPick ? () => onPick(d.date) : undefined} accessibilityLabel={`${d.date} ${d.score}%`}
                style={{ width: size, height: size, borderRadius: 3, backgroundColor: shade(d.score) }} />
            ) : <View key={ri} style={{ width: size, height: size }} />)}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
        <Text style={{ fontSize: 11, color: c.muted }}>{less}</Text>
        {[0, 30, 55, 80, 100].map((s) => <View key={s} style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: shade(s) }} />)}
        <Text style={{ fontSize: 11, color: c.muted }}>{more}</Text>
      </View>
    </View>
  );
}
