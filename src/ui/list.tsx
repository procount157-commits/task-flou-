import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, View } from 'react-native';

import { useLang, useTheme } from '@/ctx/Lang';
import { Tap } from '@/ui/motion';

export type IconName = keyof typeof Ionicons.glyphMap;

/** A small rounded square holding an icon or an emoji on a tint of its own colour. */
export function Tile({ icon, emoji, color, size = 34 }: { icon?: IconName; emoji?: string; color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: color + '22', alignItems: 'center', justifyContent: 'center' }}>
      {emoji ? <Text style={{ fontSize: size * 0.52 }}>{emoji}</Text> : <Ionicons name={icon ?? 'ellipse-outline'} size={size * 0.56} color={color} />}
    </View>
  );
}

/** One quiet card holding rows, with an optional small heading above it. */
export function ListGroup({ title, children }: { title?: string; children?: React.ReactNode }) {
  const c = useTheme();
  const { dir } = useLang();
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={{ gap: 7 }}>
      {title ? <Text style={{ fontSize: 13, fontWeight: '600', color: c.muted, paddingHorizontal: 6, writingDirection: dir, textAlign: dir === 'rtl' ? 'right' : 'left' }}>{title}</Text> : null}
      <View style={{ backgroundColor: c.card, borderRadius: 16, overflow: 'hidden' }}>
        {rows.map((row, i) => (
          <View key={i}>
            {i ? <View style={{ height: 1, backgroundColor: c.border, marginStart: 62 }} /> : null}
            {row}
          </View>
        ))}
      </View>
    </View>
  );
}

type RowProps = {
  title: string;
  sub?: string;
  icon?: IconName;
  emoji?: string;
  color?: string;
  onPress?: () => void;
  /** what sits at the far end instead of the chevron */
  end?: React.ReactNode;
  danger?: boolean;
};

/** A row of a list: tile, title with an optional line under it, and where it leads. */
export function ListRow({ title, sub, icon, emoji, color, onPress, end, danger }: RowProps) {
  const c = useTheme();
  const { dir } = useLang();
  const tint = danger ? c.danger : color ?? c.primary;
  const align = dir === 'rtl' ? 'right' : 'left';
  return (
    <Tap onPress={onPress} give={0.98} feel="tick" accessibilityRole="button" accessibilityLabel={title}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: sub ? 11 : 13, minHeight: 56 }}>
      {icon || emoji ? <Tile icon={icon} emoji={emoji} color={tint} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 15.5, fontWeight: '600', color: danger ? c.danger : c.text, writingDirection: dir, textAlign: align }}>{title}</Text>
        {sub ? <Text numberOfLines={2} style={{ fontSize: 12.5, color: c.muted, writingDirection: dir, textAlign: align, lineHeight: 18 }}>{sub}</Text> : null}
      </View>
      {end !== undefined ? end : (onPress ? <Ionicons name={dir === 'rtl' ? 'chevron-back' : 'chevron-forward'} size={18} color={c.muted} /> : null)}
    </Tap>
  );
}

/** A round "add" sign for the end of a row. */
export function AddMark() {
  const c = useTheme();
  return (
    <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="add" size={20} color={c.onPrimary} />
    </View>
  );
}

/** A circular button with only an icon, for the "more" corner of a card. */
export function MoreBtn({ onPress, label }: { onPress: () => void; label: string }) {
  const c = useTheme();
  return (
    <Tap onPress={onPress} give={0.9} hitSlop={8} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.soft }}>
      <Ionicons name="ellipsis-horizontal" size={18} color={c.text} />
    </Tap>
  );
}
