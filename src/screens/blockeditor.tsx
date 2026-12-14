import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { BLOCK_TYPES, backspace, block, filterTypes, move, nextType, numberOf, shortcut, slashQuery, splitAt, type Block, type BlockType } from '@/core/blocks';
import { useLang, useTheme } from '@/ctx/Lang';
import { Sheet } from '@/ui/kit';
import { ListGroup, ListRow } from '@/ui/list';
import { Text, useFontFamily } from '@/ui/text';

const SIZE: Partial<Record<BlockType, number>> = { h1: 27, h2: 21, h3: 17.5 };
const ICON: Record<BlockType, React.ComponentProps<typeof Ionicons>['name']> = {
  text: 'text', h1: 'text', h2: 'text', h3: 'text', bullet: 'list', number: 'list-circle', todo: 'checkbox-outline',
  toggle: 'caret-down', quote: 'chatbox-ellipses-outline', callout: 'bulb-outline', divider: 'remove',
};

type Props = { blocks: Block[]; onChange: (b: Block[]) => void };

// A Notion-like page body: one text field per block, Enter makes a new block, Backspace on an empty one
// removes it, "/" opens the block menu and markdown at the start of a line ("# ", "- ", "[] ", "> ") converts it.
export function BlockEditor({ blocks, onChange }: Props) {
  const c = useTheme();
  const { t, dir } = useLang();
  const refs = useRef(new Map<string, TextInput | null>());
  const [focus, setFocus] = useState<string | null>(null);
  const [slashFor, setSlashFor] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  // focus moves as soon as the new block is on screen, before the next key arrives
  useLayoutEffect(() => {
    if (focus) refs.current.get(focus)?.focus();
  }, [focus, blocks]);

  const patch = useCallback((id: string, p: Partial<Block>) => onChange(blocks.map((b) => (b.id === id ? { ...b, ...p } : b))), [blocks, onChange]);

  const change = (b: Block, text: string) => {
    const kind = b.type === 'text' ? shortcut(text) : null;
    if (kind === 'divider') {
      const after = block();
      const i = blocks.findIndex((x) => x.id === b.id);
      onChange([...blocks.slice(0, i), { ...b, type: 'divider', text: '' }, after, ...blocks.slice(i + 1)]);
      setFocus(after.id);
      return;
    }
    if (kind) {
      onChange(blocks.map((x) => (x.id === b.id ? { ...block(kind), id: b.id } : x)));
      return;
    }
    const split = splitAt(blocks, b.id, text);
    if (split) {
      setSlashFor(null);
      onChange(split.blocks);
      setFocus(split.focus);
      return;
    }
    setSlashFor(slashQuery(text) !== null ? b.id : null);
    patch(b.id, { text });
  };

  const turnInto = (id: string, type: BlockType) => {
    const b = blocks.find((x) => x.id === id);
    if (!b) return;
    const text = slashQuery(b.text) !== null ? '' : b.text;
    if (type === 'divider') {
      const after = block();
      const i = blocks.indexOf(b);
      onChange([...blocks.slice(0, i), { ...b, type, text: '' }, after, ...blocks.slice(i + 1)]);
      setFocus(after.id);
    } else {
      onChange(blocks.map((x) => (x.id === id ? { ...x, type, text, ...(type === 'toggle' ? { open: true, children: x.children ?? [] } : {}) } : x)));
      setFocus(id);
    }
    setSlashFor(null);
    setMenuFor(null);
  };

  const onKey = (b: Block, key: string) => {
    if (key === 'Backspace' && !b.text) {
      const r = backspace(blocks, b.id);
      if (r.blocks !== blocks) {
        onChange(r.blocks);
        setFocus(r.focus);
      }
    }
  };

  const addBelow = (id?: string) => {
    const i = id ? blocks.findIndex((x) => x.id === id) : blocks.length - 1;
    const last = blocks[i];
    if (!id && last && !last.text && last.type === 'text') return setFocus(last.id);
    const nb = block(last ? nextType(last.type) : 'text');
    onChange([...blocks.slice(0, i + 1), nb, ...blocks.slice(i + 1)]);
    setFocus(nb.id);
  };

  const fontFamily = useFontFamily();
  const boldFamily = useFontFamily(700);
  const align = dir === 'rtl' ? 'right' : 'left';
  const menuBlock = blocks.find((b) => b.id === menuFor);

  return (
    <View style={{ direction: dir, gap: 2 }}>
      {blocks.map((b, i) => {
        const heading = b.type === 'h1' || b.type === 'h2' || b.type === 'h3';
        const size = SIZE[b.type] ?? 16;
        const input = (
          <TextInput
            ref={(r) => { refs.current.set(b.id, r); }}
            value={b.text}
            onChangeText={(x) => change(b, x)}
            onKeyPress={(e) => onKey(b, e.nativeEvent.key)}
            onFocus={() => setFocus(null)}
            multiline
            scrollEnabled={false}
            placeholder={i === blocks.length - 1 || heading ? (heading ? t.pages.types[b.type] : t.pages.placeholder) : undefined}
            placeholderTextColor={c.muted}
            style={{
              flex: 1, color: b.type === 'todo' && b.checked ? c.muted : c.text, fontSize: size, lineHeight: Math.round(size * 1.55),
              fontFamily: heading ? boldFamily : fontFamily, fontWeight: heading && !boldFamily ? '700' : 'normal',
              textDecorationLine: b.type === 'todo' && b.checked ? 'line-through' : 'none', textAlign: align, writingDirection: dir,
              paddingVertical: 3, minHeight: Math.round(size * 1.55) + 6, outlineStyle: 'none',
            } as any}
          />
        );
        const lead =
          b.type === 'bullet' ? <Text style={{ color: c.text, fontSize: 18, width: 22, textAlign: 'center' }}>•</Text>
          : b.type === 'number' ? <Text style={{ color: c.text, fontSize: 15.5, minWidth: 22, textAlign: 'center' }}>{numberOf(blocks, i)}.</Text>
          : b.type === 'todo' ? (
            <Pressable onPress={() => patch(b.id, { checked: !b.checked })} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: !!b.checked }}
              style={{ width: 19, height: 19, marginHorizontal: 2, borderRadius: 4, borderWidth: 1.6, borderColor: b.checked ? c.primary : c.muted, backgroundColor: b.checked ? c.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {b.checked ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
            </Pressable>
          )
          : b.type === 'toggle' ? (
            <Pressable onPress={() => patch(b.id, { open: !b.open })} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: !!b.open }} style={{ width: 22, alignItems: 'center' }}>
              <Ionicons name={b.open ? 'caret-down' : dir === 'rtl' ? 'caret-back' : 'caret-forward'} size={15} color={c.text} />
            </Pressable>
          )
          : b.type === 'callout' ? <Text style={{ fontSize: 18 }}>💡</Text>
          : null;
        return (
          <View key={b.id}>
            <View style={{
              flexDirection: 'row', alignItems: heading ? 'center' : 'flex-start', gap: 6, marginTop: heading ? (b.type === 'h1' ? 14 : 10) : 0,
              ...(b.type === 'quote' ? { borderStartWidth: 3, borderColor: c.text, paddingStart: 12 } : {}),
              ...(b.type === 'callout' ? { backgroundColor: c.soft, borderRadius: 8, padding: 10 } : {}),
            }}>
              <Pressable onPress={() => setMenuFor(b.id)} onLongPress={() => setMenuFor(b.id)} hitSlop={6} accessibilityRole="button" accessibilityLabel={t.pages.blockMenu}
                style={{ width: 16, paddingTop: heading ? 0 : 8, opacity: 0.35 }}>
                <Ionicons name="reorder-two" size={16} color={c.muted} />
              </Pressable>
              {lead ? <View style={{ paddingTop: heading ? 0 : b.type === 'callout' ? 2 : 6 }}>{lead}</View> : null}
              {b.type === 'divider'
                ? <Pressable onPress={() => setMenuFor(b.id)} style={{ flex: 1, paddingVertical: 12 }}><View style={{ height: 1, backgroundColor: c.border }} /></Pressable>
                : input}
            </View>
            {b.type === 'toggle' && b.open ? <ToggleBody b={b} onChange={(children) => patch(b.id, { children })} /> : null}
            {slashFor === b.id ? (
              <View style={{ marginStart: 22, marginVertical: 4, backgroundColor: c.card, borderRadius: 10, borderWidth: 0.5, borderColor: c.border, paddingVertical: 4, maxWidth: 320 }}>
                {filterTypes(slashQuery(b.text) ?? '', t.pages.types).map((k) => (
                  <Pressable key={k} onPress={() => turnInto(b.id, k)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingHorizontal: 12 }}>
                    <View style={{ width: 26, height: 26, borderRadius: 6, borderWidth: 0.5, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={ICON[k]} size={15} color={c.text} /></View>
                    <Text style={{ color: c.text, fontSize: 14.5 }}>{t.pages.types[k]}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}

      <Pressable onPress={() => addBelow()} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10, paddingStart: 22, opacity: 0.6 }}>
        <Ionicons name="add" size={17} color={c.muted} />
        <Text style={{ color: c.muted, fontSize: 14 }}>{t.pages.addBlock}</Text>
      </Pressable>

      <Sheet visible={!!menuBlock} onClose={() => setMenuFor(null)} title={t.pages.blockMenu}>
        {menuBlock ? (
          <>
            <ListGroup>
              <ListRow title={t.pages.up} icon="arrow-up" onPress={() => { onChange(move(blocks, menuBlock.id, -1)); setMenuFor(null); }} />
              <ListRow title={t.pages.down} icon="arrow-down" onPress={() => { onChange(move(blocks, menuBlock.id, 1)); setMenuFor(null); }} />
              <ListRow title={t.pages.del} icon="trash" danger onPress={() => { const rest = blocks.filter((x) => x.id !== menuBlock.id); onChange(rest.length ? rest : [block()]); setMenuFor(null); }} />
            </ListGroup>
            <Text style={{ color: c.muted, fontSize: 13, marginTop: 12, marginBottom: 6, textAlign: align }}>{t.pages.turnInto}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, direction: dir }}>
              {BLOCK_TYPES.map((k) => (
                <Pressable key={k} onPress={() => turnInto(menuBlock.id, k)} accessibilityRole="button"
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 8, backgroundColor: menuBlock.type === k ? c.text : c.soft }}>
                  <Ionicons name={ICON[k]} size={14} color={menuBlock.type === k ? c.bg : c.text} />
                  <Text style={{ color: menuBlock.type === k ? c.bg : c.text, fontSize: 13.5 }}>{t.pages.types[k]}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
      </Sheet>
    </View>
  );
}

// The lines folded inside a toggle: plain text, Enter adds a line, Backspace on an empty line removes it.
function ToggleBody({ b, onChange }: { b: Block; onChange: (children: Block[]) => void }) {
  const c = useTheme();
  const { t, dir } = useLang();
  const fontFamily = useFontFamily();
  const refs = useRef(new Map<string, TextInput | null>());
  const [focus, setFocus] = useState<string | null>(null);
  const kids = b.children?.length ? b.children : null;
  useLayoutEffect(() => {
    if (focus) refs.current.get(focus)?.focus();
  }, [focus, b.children]);
  if (!kids) {
    return (
      <Pressable onPress={() => { const k = block(); onChange([k]); setFocus(k.id); }} style={{ [dir === 'rtl' ? 'marginRight' : 'marginLeft']: 46, paddingVertical: 4 }}>
        <Text style={{ color: c.muted, fontSize: 14 }}>{t.pages.toggleEmpty}</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ [dir === 'rtl' ? 'marginRight' : 'marginLeft']: 46 }}>
      {kids.map((k) => (
        <TextInput
          key={k.id}
          ref={(r) => { refs.current.set(k.id, r); }}
          value={k.text}
          multiline
          scrollEnabled={false}
          onChangeText={(x) => {
            const s = splitAt(kids, k.id, x);
            if (s) { onChange(s.blocks.map((y) => ({ ...y, type: 'text' }))); setFocus(s.focus); }
            else onChange(kids.map((y) => (y.id === k.id ? { ...y, text: x } : y)));
          }}
          onKeyPress={(e) => {
            if (e.nativeEvent.key === 'Backspace' && !k.text) {
              const i = kids.indexOf(k);
              const rest = kids.filter((y) => y.id !== k.id);
              onChange(rest);
              if (rest.length) setFocus(rest[Math.max(0, i - 1)].id);
            }
          }}
          style={{ color: c.text, fontSize: 15.5, lineHeight: 24, paddingVertical: 2, fontFamily, textAlign: dir === 'rtl' ? 'right' : 'left', writingDirection: dir, outlineStyle: 'none' } as any}
        />
      ))}
    </View>
  );
}
