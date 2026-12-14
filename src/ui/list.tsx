import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, View } from 'react-native';

import { useLang, useTheme } from '@/ctx/Lang';
import { Tap } from '@/ui/motion';

export type IconName = keyof typeof Ionicons.glyphMap;

// Lists in the manner of a phone's own settings: rounded grouped cards on a plain page, a small
// coloured square with a white glyph at the head of each row, and hairlines between rows.

// each glyph keeps one colour wherever it shows, so a place is known by its colour too
const HUE: Record<string, string> = {
  sparkles: '#5e5ce6', 'document-text': '#8e8e93', server: '#ff9f0a', time: '#ff9f0a', trophy: '#ffcc00', flame: '#ff9f0a', grid: '#30d158', clipboard: '#64d2ff',
  home: '#0a84ff', search: '#8e8e93', alarm: '#ff375f', 'lock-closed': '#64d2ff', 'phone-portrait': '#8e8e93',
  book: '#bf5af2', 'stats-chart': '#0a84ff', 'trending-up': '#30d158', sync: '#5e5ce6', bulb: '#ffcc00', school: '#ff9f0a',
  wallet: '#30d158', albums: '#ff375f', mail: '#0a84ff', settings: '#8e8e93', options: '#8e8e93', pulse: '#ff453a',
  people: '#30d158', card: '#ffcc00', language: '#0a84ff', moon: '#5e5ce6', sunny: '#ff9f0a', 'log-out': '#ff453a',
  water: '#64d2ff', walk: '#30d158', heart: '#ff375f', leaf: '#30d158', moon_: '#5e5ce6', flag: '#ff9f0a', bed: '#5e5ce6',
  barbell: '#ff9f0a', nutrition: '#30d158', fitness: '#ff375f', body: '#ff9f0a', happy: '#ffcc00', create: '#ff9f0a',
  call: '#30d158', chatbubbles: '#0a84ff', hand: '#bf5af2', star: '#ffcc00', medkit: '#ff453a', cafe: '#ac8e68',
};
export const hueOf = (icon: string) => HUE[icon.replace(/-outline$/, '')] ?? '#8e8e93';

/** A rounded square holding one white glyph on its colour. */
export function Tile({ icon, size = 30, tint }: { icon: IconName; size?: number; tint?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.24), backgroundColor: tint ?? hueOf(icon), alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={Math.round(size * 0.58)} color="#ffffff" />
    </View>
  );
}

/** A large bold title over a block. */
export function Heading({ title, top = 10 }: { title: string; top?: number }) {
  const c = useTheme();
  const { dir } = useLang();
  return <Text style={{ fontSize: 22, fontWeight: '700', color: c.text, marginTop: top, letterSpacing: -0.2, writingDirection: dir, textAlign: dir === 'rtl' ? 'right' : 'left' }}>{title}</Text>;
}

/** A grouped card of rows with a small caption over it. */
export function ListGroup({ title, children }: { title?: string; children?: React.ReactNode }) {
  const c = useTheme();
  const { dir } = useLang();
  const rows = React.Children.toArray(children).filter(Boolean);
  if (!rows.length) return null;
  return (
    <View style={{ gap: 7 }}>
      {title ? <Text style={{ fontSize: 13.5, color: c.muted, paddingHorizontal: 16, writingDirection: dir, textAlign: dir === 'rtl' ? 'right' : 'left' }}>{title}</Text> : null}
      <View style={{ backgroundColor: c.card, borderRadius: 14, overflow: 'hidden' }}>
        {rows.map((r, i) => (
          <React.Fragment key={(r as any).key ?? i}>
            {i ? <View style={{ height: 0.5, backgroundColor: c.border, marginStart: 58 }} /> : null}
            {r}
          </React.Fragment>
        ))}
      </View>
    </View>
  );
}

type RowProps = {
  title: string;
  sub?: string;
  icon?: IconName;
  onPress?: () => void;
  /** what sits at the far end instead of the chevron */
  end?: React.ReactNode;
  danger?: boolean;
};

/** A row: coloured glyph, title with an optional quiet line under it, and where it leads. */
export function ListRow({ title, sub, icon, onPress, end, danger }: RowProps) {
  const c = useTheme();
  const { dir } = useLang();
  const align = dir === 'rtl' ? 'right' : 'left';
  return (
    <Tap onPress={onPress} give={0.99} feel="tick" accessibilityRole="button" accessibilityLabel={title}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, paddingHorizontal: 14, minHeight: 50 }}>
      {icon ? <Tile icon={icon} tint={danger ? c.danger : undefined} /> : null}
      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: '600', color: danger ? c.danger : c.text, writingDirection: dir, textAlign: align }}>{title}</Text>
        {sub ? <Text numberOfLines={1} style={{ fontSize: 13, color: c.muted, writingDirection: dir, textAlign: align }}>{sub}</Text> : null}
      </View>
      {end !== undefined ? end : onPress ? <Ionicons name={dir === 'rtl' ? 'chevron-back' : 'chevron-forward'} size={17} color={c.muted} style={{ opacity: 0.6 }} /> : null}
    </Tap>
  );
}

/** Shortcuts two to a line: a glyph block flush to one side and a bold name. */
export function ShortcutGrid({ items }: { items: { label: string; icon: IconName; onPress: () => void }[] }) {
  const c = useTheme();
  const { dir } = useLang();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {items.map((x) => (
        <Tap key={x.label} onPress={x.onPress} give={0.97} feel="tick" accessibilityRole="button" accessibilityLabel={x.label}
          style={{ width: '48.6%', height: 56, flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, borderRadius: 6, overflow: 'hidden' }}>
          <View style={{ width: 56, height: 56, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={x.icon} size={24} color={c.text} />
          </View>
          <Text numberOfLines={2} style={{ flex: 1, paddingHorizontal: 10, fontSize: 13.5, fontWeight: '700', color: c.text, writingDirection: dir, textAlign: dir === 'rtl' ? 'right' : 'left' }}>{x.label}</Text>
        </Tap>
      ))}
    </View>
  );
}

/** The "add" mark at the end of a row: an outlined plus, filled with a tick once added. */
export function AddMark({ added }: { added?: boolean }) {
  const c = useTheme();
  return <Ionicons name={added ? 'checkmark-circle' : 'add-circle'} size={28} color={added ? c.success : c.primary} />;
}

/** The three dots of a card's options. */
export function MoreBtn({ onPress, label }: { onPress: () => void; label: string }) {
  const c = useTheme();
  return (
    <Tap onPress={onPress} give={0.9} hitSlop={10} accessibilityRole="button" accessibilityLabel={label} style={{ padding: 4 }}>
      <Ionicons name="ellipsis-horizontal" size={20} color={c.muted} />
    </Tap>
  );
}
