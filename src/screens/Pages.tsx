import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, TextInput, View, useWindowDimensions } from 'react-native';

import { BlockEditor } from './blockeditor';
import { block, fromPlain, toPlain, type Block } from '@/core/blocks';
import { useLang, useTheme } from '@/ctx/Lang';
import { db, useEntity } from '@/lib/db';
import { InvokeLLM } from '@/lib/integrations';
import type { Page } from '@/lib/types';
import { Btn, Empty, confirm, notice } from '@/ui/kit';
import { Text, useFontFamily } from '@/ui/text';

const TEMPLATES: Record<string, { icon: string; ar: string; en: string }> = {
  blank: { icon: '📄', ar: '', en: '' },
  project: { icon: '🚀', ar: '## الهدف\nما الذي سيتغير عند الانتهاء؟\n## الخطوات\n[] الخطوة الأولى\n[] الخطوة الثانية\n## الموارد\n- \n> ملاحظات\n  اكتب هنا', en: '## Goal\nWhat changes when this is done?\n## Steps\n[] First step\n[] Second step\n## Resources\n- \n> Notes\n  Write here' },
  journal: { icon: '📔', ar: '## كيف أشعر؟\n\n## ثلاثة أشياء ممتن لها\n1. \n2. \n3. \n## ماذا تعلمت اليوم؟\n\n## أهم شيء غداً\n[] ', en: '## How do I feel?\n\n## Three things I am grateful for\n1. \n2. \n3. \n## What did I learn today?\n\n## Most important thing tomorrow\n[] ' },
  dump: { icon: '🧠', ar: '## كل ما في رأسي\n- \n## ما يمكن فعله الآن\n[] \n## ما يحتاج قراراً\n- ', en: '## Everything on my mind\n- \n## What I can do now\n[] \n## What needs a decision\n- ' },
  meeting: { icon: '🤝', ar: '## الحضور\n- \n## النقاط\n1. \n## القرارات\n- \n## المهام بعد الاجتماع\n[] ', en: '## Attendees\n- \n## Agenda\n1. \n## Decisions\n- \n## Action items\n[] ' },
};

export default function Pages() {
  const c = useTheme();
  const { t, lang, dir } = useLang();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const pages = useEntity('Page');
  const { width } = useWindowDimensions();
  const wide = Platform.OS === 'web' && width >= 900;
  const current = pages.items.find((p) => p.id === params.id);

  const open = (id?: string) => router.setParams({ id: id ?? '' });
  const create = async (parent_id?: string, tpl = 'blank') => {
    const tp = TEMPLATES[tpl];
    const p = await db.create('Page', { title: tpl === 'blank' ? '' : t.pages.templates[tpl as keyof typeof t.pages.templates], icon: tp.icon, parent_id, blocks: tpl === 'blank' ? [block()] : templateBlocks(lang === 'ar' ? tp.ar : tp.en), order: Date.now() } as any);
    open(p.id);
  };

  const tree = <PageTree pages={pages.items} current={params.id} onOpen={open} onCreate={create} />;

  return (
    <View style={{ flex: 1, flexDirection: 'row', direction: dir, backgroundColor: c.bg }}>
      {wide || !current ? (
        <View style={wide ? { width: 270, backgroundColor: c.card, borderEndWidth: 0.5, borderColor: c.border } : { flex: 1 }}>
          {tree}
        </View>
      ) : null}
      {current ? <PageView key={current.id} page={current} all={pages.items} onOpen={open} onCreate={create} wide={wide} />
        : wide ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Empty icon="📄" text={t.pages.empty} /></View> : null}
    </View>
  );
}

function templateBlocks(md: string): Block[] {
  if (!md) return [block()];
  // keep blank lines as empty paragraphs so the template leaves room to write
  const out: Block[] = [];
  for (const line of md.split('\n')) {
    if (/^\s{2,}\S/.test(line) && out.length && out[out.length - 1].type === 'toggle') {
      out[out.length - 1].children!.push(block('text', line.trim()));
      continue;
    }
    const m = line.match(/^(\[\]|-|\d+\.)\s*$/);
    if (m) out.push(block(m[1] === '[]' ? 'todo' : m[1] === '-' ? 'bullet' : 'number'));
    else if (!line.trim()) out.push(block());
    else out.push(fromPlain(line)[0]);
  }
  return out;
}

function PageTree({ pages, current, onOpen, onCreate }: { pages: Page[]; current?: string; onOpen: (id?: string) => void; onCreate: (parent?: string, tpl?: string) => void }) {
  const c = useTheme();
  const { t, dir } = useLang();
  const [shut, setShut] = useState<Set<string>>(new Set());
  const kids = useMemo(() => {
    const m = new Map<string, Page[]>();
    for (const p of pages) {
      const k = p.parent_id && pages.some((x) => x.id === p.parent_id) ? p.parent_id : '';
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    for (const v of m.values()) v.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return m;
  }, [pages]);
  const row = (p: Page, depth: number): React.ReactNode => {
    const sub = kids.get(p.id) ?? [];
    const isOpen = !shut.has(p.id);
    return (
      <View key={p.id}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingEnd: 8, paddingStart: 8 + depth * 16, borderRadius: 7, backgroundColor: current === p.id ? c.soft : 'transparent' }}>
          <Pressable onPress={() => setShut((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} hitSlop={6} style={{ width: 18, alignItems: 'center', opacity: sub.length ? 1 : 0.25 }}>
            <Ionicons name={isOpen && sub.length ? 'chevron-down' : dir === 'rtl' ? 'chevron-back' : 'chevron-forward'} size={13} color={c.muted} />
          </Pressable>
          <Pressable onPress={() => onOpen(p.id)} accessibilityRole="button" accessibilityState={{ selected: current === p.id }} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={{ fontSize: 15 }}>{p.icon || '📄'}</Text>
            <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: 14.5 }}>{p.title || t.pages.untitled}</Text>
          </Pressable>
          <Pressable onPress={() => onCreate(p.id)} hitSlop={6} accessibilityRole="button" accessibilityLabel={t.pages.addSub} style={{ opacity: 0.55 }}>
            <Ionicons name="add" size={17} color={c.muted} />
          </Pressable>
        </View>
        {isOpen ? sub.map((s) => row(s, depth + 1)) : null}
      </View>
    );
  };
  const roots = kids.get('') ?? [];
  return (
    <ScrollView contentContainerStyle={{ padding: 8, paddingBottom: 100, gap: 1 }}>
      <Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '600', paddingHorizontal: 10, paddingVertical: 6, textAlign: dir === 'rtl' ? 'right' : 'left' }}>{t.pages.title}</Text>
      {roots.map((p) => row(p, 0))}
      <Pressable onPress={() => onCreate()} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 10 }}>
        <Ionicons name="add" size={18} color={c.primary} />
        <Text style={{ color: c.primary, fontSize: 14.5 }}>{t.pages.newPage}</Text>
      </Pressable>
      {!roots.length ? (
        <View style={{ padding: 10, gap: 8 }}>
          <Text style={{ color: c.muted, fontSize: 13.5, textAlign: dir === 'rtl' ? 'right' : 'left' }}>{t.pages.start}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, direction: dir }}>
            {Object.keys(TEMPLATES).map((k) => (
              <Pressable key={k} onPress={() => onCreate(undefined, k)} style={{ paddingVertical: 7, paddingHorizontal: 10, borderRadius: 8, backgroundColor: c.soft }}>
                <Text style={{ color: c.text, fontSize: 13.5 }}>{TEMPLATES[k].icon} {t.pages.templates[k as keyof typeof t.pages.templates]}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

function PageView({ page, all, onOpen, onCreate, wide }: { page: Page; all: Page[]; onOpen: (id?: string) => void; onCreate: (parent?: string, tpl?: string) => void; wide: boolean }) {
  const c = useTheme();
  const { t, lang, dir } = useLang();
  const bold = useFontFamily(700);
  const [title, setTitle] = useState(page.title);
  const [icon, setIcon] = useState(page.icon ?? '📄');
  const [blocks, setBlocks] = useState<Block[]>(page.blocks?.length ? page.blocks : [block()]);
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<Block[] | null>(null);
  const dirty = useRef(0);

  // edits are saved a moment after typing stops, which also sends them to the other phones
  useEffect(() => {
    if (!dirty.current) return;
    const h = setTimeout(() => { db.update('Page', page.id, { title, icon, blocks }); dirty.current = 0; }, 600);
    return () => clearTimeout(h);
  }, [title, icon, blocks, page.id]);
  // a change from another phone is taken in only while nothing here is waiting to be saved
  useEffect(() => {
    if (dirty.current) return;
    setTitle(page.title);
    setIcon(page.icon ?? '📄');
    if (page.blocks?.length) setBlocks(page.blocks);
  }, [page.updated_date]); // eslint-disable-line react-hooks/exhaustive-deps

  const edit = <T,>(set: (v: T) => void) => (v: T) => { dirty.current = Date.now(); set(v); };
  const trail: Page[] = [];
  for (let p = all.find((x) => x.id === page.parent_id); p && trail.length < 8; p = all.find((x) => x.id === p!.parent_id)) trail.unshift(p);
  const subs = all.filter((p) => p.parent_id === page.id);

  const organise = async () => {
    setBusy(true);
    try {
      const text = await InvokeLLM([
        { role: 'system', content: `You organise a personal note page. Rewrite it as clear structure in ${lang === 'ar' ? 'Arabic' : 'English'}: "## " headings, "- " bullets, "[] " for actionable to-dos, "1. " for ordered steps, "> " for a collapsible section with its lines indented by two spaces. Keep every idea and fact from the original, add nothing invented, merge duplicates. Reply with the page only.` },
        { role: 'user', content: `Title: ${title}\n\n${toPlain(blocks)}` },
      ]);
      setUndo(blocks);
      edit(setBlocks)(fromPlain(text));
    } catch (e) {
      notice(`${t.pages.aiFail} ${String((e as Error)?.message ?? e).slice(0, 120)}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = () => confirm(t.pages.delPageQ, async () => {
    const ids = new Set([page.id]);
    let grew = true;
    while (grew) { grew = false; for (const p of all) if (p.parent_id && ids.has(p.parent_id) && !ids.has(p.id)) { ids.add(p.id); grew = true; } }
    for (const id of ids) await db.remove('Page', id);
    onOpen(page.parent_id);
  }, t.c.delete, t.c.cancel);

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: wide ? 56 : 18, paddingTop: 14, paddingBottom: 160, maxWidth: 860, width: '100%', alignSelf: 'center', gap: 6 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, direction: dir, flexWrap: 'wrap' }}>
        {!wide ? (
          <Pressable onPress={() => onOpen(page.parent_id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t.c.back}>
            <Ionicons name={dir === 'rtl' ? 'chevron-forward' : 'chevron-back'} size={20} color={c.primary} />
          </Pressable>
        ) : null}
        {trail.map((p) => (
          <Pressable key={p.id} onPress={() => onOpen(p.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={{ color: c.muted, fontSize: 13 }}>{p.icon} {p.title || t.pages.untitled}</Text>
            <Text style={{ color: c.muted, fontSize: 13 }}>/</Text>
          </Pressable>
        ))}
        <View style={{ flex: 1 }} />
        <Pressable onPress={remove} hitSlop={8} accessibilityRole="button" accessibilityLabel={t.pages.delPage}><Ionicons name="trash-outline" size={19} color={c.muted} /></Pressable>
      </View>

      <TextInput value={icon} onChangeText={(v) => edit(setIcon)(Array.from(v).slice(-1).join('') || '📄')} style={{ fontSize: 46, width: 72, marginTop: 18, textAlign: dir === 'rtl' ? 'right' : 'left', outlineStyle: 'none' } as any} />
      <TextInput value={title} onChangeText={edit(setTitle)} placeholder={t.pages.titlePh} placeholderTextColor={c.muted} multiline scrollEnabled={false}
        style={{ color: c.text, fontSize: 34, fontFamily: bold, fontWeight: bold ? 'normal' : '700', textAlign: dir === 'rtl' ? 'right' : 'left', writingDirection: dir, paddingVertical: 4, outlineStyle: 'none' } as any} />

      <View style={{ flexDirection: 'row', gap: 8, direction: dir, marginBottom: 8, flexWrap: 'wrap' }}>
        <Btn small kind="ghost" title={busy ? t.pages.aiBusy : t.pages.ai} loading={busy} disabled={busy} onPress={organise} />
        {undo ? <Btn small kind="ghost" title={t.pages.aiUndo} onPress={() => { edit(setBlocks)(undo); setUndo(null); }} /> : null}
      </View>

      <BlockEditor blocks={blocks} onChange={edit(setBlocks)} />

      {subs.length ? (
        <View style={{ marginTop: 20, gap: 2 }}>
          <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600', textAlign: dir === 'rtl' ? 'right' : 'left' }}>{t.pages.subpages}</Text>
          {subs.map((p) => (
            <Pressable key={p.id} onPress={() => onOpen(p.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, direction: dir }}>
              <Text style={{ fontSize: 16 }}>{p.icon || '📄'}</Text>
              <Text style={{ color: c.text, fontSize: 15, textDecorationLine: 'underline', textDecorationColor: c.border }}>{p.title || t.pages.untitled}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Pressable onPress={() => onCreate(page.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, direction: dir, opacity: 0.6 }}>
        <Ionicons name="document-outline" size={16} color={c.muted} />
        <Text style={{ color: c.muted, fontSize: 14 }}>{t.pages.addSub}</Text>
      </Pressable>
    </ScrollView>
  );
}
