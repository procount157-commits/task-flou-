import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, View } from 'react-native';

import { useLang, useTheme } from '@/ctx/Lang';
import { Tap } from '@/ui/motion';

export type IconName = keyof typeof Ionicons.glyphMap;

// One voice for every list: plain glyphs in a single colour on a quiet square, the way a music library
// shows its shelves. Colour is left for what is alive (the primary action, a danger, a done mark).

/** A square holding one plain glyph. */
export function Tile({ icon, size = 40, tint }: { icon: IconName; size?: number; tint?: string }) {
  const c = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.18), backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={tint ?? c.text} />
    </View>
  );
}

/** A big bold heading over a block, the only ornament a section gets. */
export function Heading({ title, top = 10 }: { title: string; top?: number }) {
  const c = useTheme();
  const { dir } = useLang();
  return <Text style={{ fontSize: 20, fontWeight: '800', color: c.text, marginTop: top, letterSpacing: -0.2, writingDirection: dir, textAlign: dir === 'rtl' ? 'right' : 'left' }}>{title}</Text>;
}

/** Rows one under the other on the page itself, no box around them. */
export function ListGroup({ title, children }: { title?: string; children?: React.ReactNode }) {
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={{ gap: 2 }}>
      {title ? <Heading title={title} /> : null}
      <View style={{ marginTop: title ? 6 : 0 }}>{rows}</View>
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

/** A row: glyph, title with an optional quiet line under it, and where it leads. */
export function ListRow({ title, sub, icon, onPress, end, danger }: RowProps) {
  const c = useTheme();
  const { dir } = useLang();
  const align = dir === 'rtl' ? 'right' : 'left';
  return (
    <Tap onPress={onPress} give={0.98} feel="tick" accessibilityRole="button" accessibilityLabel={title}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 9, minHeight: 58 }}>
      {icon ? <Tile icon={icon} tint={danger ? c.danger : undefined} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 15.5, fontWeight: '700', color: danger ? c.danger : c.text, writingDirection: dir, textAlign: align }}>{title}</Text>
        {sub ? <Text numberOfLines={1} style={{ fontSize: 13, color: c.muted, writingDirection: dir, textAlign: align }}>{sub}</Text> : null}
      </View>
      {end !== undefined ? end : onPress ? <Ionicons name={dir === 'rtl' ? 'chevron-back' : 'chevron-forward'} size={18} color={c.muted} /> : null}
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
  return <Ionicons name={added ? 'checkmark-circle' : 'add-circle-outline'} size={28} color={added ? c.success : c.text} />;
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
