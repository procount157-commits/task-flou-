import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, TextInput, View } from 'react-native';

import { BOARD_GROUPS, BoardGroup, Column, cardMeta, columns, dropPatch, fmtMinutes } from '@/core/board';
import { useLang, useTheme } from '@/ctx/Lang';
import { fmtDate, today } from '@/lib/dates';
import { db, useEntity, useKV } from '@/lib/db';
import type { DailyTask, TaskList } from '@/lib/types';
import { DragArea, Draggable, DropZone } from '@/ui/drag';
import { Sheet } from '@/ui/kit';
import { ListGroup, ListRow } from '@/ui/list';
import { Text } from '@/ui/text';

const PRIO_COLOR: Record<string, string> = { high: '#ff453a', medium: '#ff9f0a', low: '#8e8e93' };
const NO_KEYS: string[] = [];

type Props = {
  tasks: DailyTask[];
  subsOf: Map<string, DailyTask[]>;
  lists: TaskList[];
  onToggle: (x: DailyTask) => void | Promise<unknown>;
  onOpen: (x: DailyTask) => void;
  /** fields a task added from the board inherits (e.g. the open list) */
  base?: Partial<DailyTask>;
};

/** ClickUp's board: pick what the columns mean, drag cards between them, add straight into a column. */
export function Kanban({ tasks, subsOf, lists, onToggle, onOpen, base }: Props) {
  const c = useTheme();
  const { t, lang, dir } = useLang();
  const goals = useEntity('Goal').items;
  const all = useEntity('DailyTask').items;
  const [by, setBy] = useKV<BoardGroup>('board:group', 'status');
  const [folded, setFolded] = useKV<string[]>('board:collapsed', NO_KEYS);
  const [query, setQuery] = useState('');
  const [moving, setMoving] = useState<DailyTask | null>(null);
  const day = today();

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? tasks.filter((x) => x.title.toLowerCase().includes(q) || (x.tags ?? []).some((g) => g.toLowerCase().includes(q))) : tasks;
  }, [tasks, query]);
  const cols = useMemo(() => columns(shown, by, { today: day, goals, lists }), [shown, by, day, goals, lists]);
  const title = (col: Column) => ('text' in col.label ? col.label.text : (t.board.cols as Record<string, string>)[col.label.k] ?? col.label.k);

  // one path for drag, the move menu and quick-add: the column decides the fields
  const move = async (x: DailyTask, key: string) => {
    const r = dropPatch(x, by, key, day);
    if (!r) return;
    if (r.reopen && x.completed) await onToggle(x);
    if (Object.keys(r.patch).length) await db.update('DailyTask', x.id, r.patch);
    if (r.complete && !x.completed) await onToggle({ ...x, ...r.patch });
  };
  const add = async (key: string, text: string) => {
    const r = dropPatch(null, by, key, day);
    await db.create('DailyTask', { title: text, date: day, priority: 'medium', completed: false, ...base, ...(r?.patch ?? {}) } as any);
  };
  const fold = (k: string) => setFolded(folded.includes(k) ? folded.filter((x) => x !== k) : [...folded, k]);

  return (
    <DragArea withDelete={false}>
      <View style={{ direction: dir, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingBottom: 6 }}>
        <Text style={{ color: c.muted, fontSize: 12.5 }}>{t.board.groupBy}</Text>
        {BOARD_GROUPS.map((k) => (
          <Pressable key={k} onPress={() => setBy(k)} accessibilityRole="button" accessibilityState={{ selected: by === k }}
            style={{ paddingVertical: 4, paddingHorizontal: 9, borderRadius: 6, backgroundColor: by === k ? c.soft : 'transparent' }}>
            <Text style={{ color: by === k ? c.text : c.muted, fontSize: 12.5, fontWeight: by === k ? '700' : '500' }}>{t.board.groups[k]}</Text>
          </Pressable>
        ))}
        <View style={{ flex: 1 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.soft, borderRadius: 8, paddingHorizontal: 8, minWidth: 170 }}>
          <Ionicons name="search" size={14} color={c.muted} />
          <TextInput value={query} onChangeText={setQuery} placeholder={t.board.search} placeholderTextColor={c.muted}
            style={{ flex: 1, color: c.text, fontSize: 13, paddingVertical: 6, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) }} />
        </View>
      </View>
      <ScrollView horizontal style={{ flex: 1, direction: dir }} contentContainerStyle={{ padding: 12, gap: 10, alignItems: 'flex-start' }}>
        {cols.map((col) => folded.includes(col.key) ? (
          <Pressable key={col.key} onPress={() => fold(col.key)} accessibilityRole="button" accessibilityLabel={title(col)}
            style={{ width: 44, minHeight: 220, borderRadius: 12, backgroundColor: c.soft, alignItems: 'center', paddingVertical: 10, gap: 8, borderTopWidth: 3, borderTopColor: col.color }}>
            <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700' }}>{col.tasks.length}</Text>
            <Text style={{ color: c.text, fontSize: 13, fontWeight: '700', transform: [{ rotate: '90deg' }], width: 160, textAlign: 'center', marginTop: 70 }} numberOfLines={1}>{title(col)}</Text>
          </Pressable>
        ) : (
          <ColumnView key={col.key} col={col} title={title(col)} subsOf={subsOf} all={all} lists={lists} goals={goals} day={day}
            onFold={() => fold(col.key)} onAdd={(text) => add(col.key, text)} onToggle={onToggle} onOpen={onOpen} onMenu={setMoving}
            onDrop={(x, zone) => zone.startsWith('col:') && zone.slice(4) !== col.key && move(x, zone.slice(4))} lang={lang} />
        ))}
      </ScrollView>
      <Sheet visible={!!moving} onClose={() => setMoving(null)} title={moving ? `${t.board.moveTo} · ${moving.title}` : ''}>
        <ListGroup>
          {cols.filter((k) => !k.noDrop).map((k) => (
            <ListRow key={k.key} title={title(k)} icon={k.tasks.some((x) => x.id === moving?.id) ? 'checkmark-circle' : 'ellipse-outline'}
              onPress={() => { const x = moving!; setMoving(null); move(x, k.key); }} />
          ))}
          {moving ? <ListRow title={t.c.edit} icon="create-outline" onPress={() => { const x = moving; setMoving(null); onOpen(x); }} /> : null}
        </ListGroup>
      </Sheet>
    </DragArea>
  );
}

function ColumnView({ col, title, subsOf, all, lists, goals, day, lang, onFold, onAdd, onToggle, onOpen, onMenu, onDrop }: {
  col: Column; title: string; subsOf: Map<string, DailyTask[]>; all: DailyTask[]; lists: TaskList[]; goals: { id: string; title: string }[]; day: string; lang: string;
  onFold: () => void; onAdd: (text: string) => void; onToggle: (x: DailyTask) => void | Promise<unknown>; onOpen: (x: DailyTask) => void; onMenu: (x: DailyTask) => void; onDrop: (x: DailyTask, zone: string) => void;
}) {
  const c = useTheme();
  const { t } = useLang();
  const [draft, setDraft] = useState<string | null>(null);
  const over = col.limit != null && col.tasks.length > col.limit;
  const submit = () => {
    const v = (draft ?? '').trim();
    if (v) onAdd(v);
    setDraft(''); // stays open for the next one, as in ClickUp
  };
  return (
    <DropZone id={`col:${col.key}`} style={{ width: 280, backgroundColor: c.soft, borderRadius: 12, padding: 8, gap: 6, borderTopWidth: 3, borderTopColor: col.color }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, paddingVertical: 2 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: col.color }} />
        <Text style={{ color: c.text, fontSize: 13.5, fontWeight: '700', flexShrink: 1 }} numberOfLines={1}>{title}</Text>
        <Text style={{ color: over ? c.danger : c.muted, fontSize: 12.5, fontWeight: over ? '700' : '500' }}>{col.tasks.length}{col.limit != null ? `/${col.limit}` : ''}</Text>
        {col.minutes ? <Text style={{ color: c.muted, fontSize: 12 }}>· {fmtMinutes(col.minutes, t.board.h, t.board.m)}</Text> : null}
        <View style={{ flex: 1 }} />
        {!col.noAdd ? (
          <Pressable onPress={() => setDraft(draft === null ? '' : null)} hitSlop={6} accessibilityLabel={t.board.add}>
            <Ionicons name="add" size={18} color={c.muted} />
          </Pressable>
        ) : null}
        <Pressable onPress={onFold} hitSlop={6} accessibilityLabel={t.board.fold}>
          <Ionicons name="contract-outline" size={15} color={c.muted} />
        </Pressable>
      </View>
      {over ? <Text style={{ color: c.danger, fontSize: 11.5, paddingHorizontal: 4 }}>{t.board.overLimit}</Text> : null}
      {draft !== null ? (
        <View style={{ backgroundColor: c.card, borderRadius: 9, padding: 8, gap: 6, borderWidth: 1, borderColor: c.primary }}>
          <TextInput autoFocus value={draft} onChangeText={setDraft} onSubmitEditing={submit} placeholder={t.board.newTask} placeholderTextColor={c.muted} blurOnSubmit={false}
            style={{ color: c.text, fontSize: 14, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) }} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={submit} style={{ backgroundColor: c.primary, borderRadius: 6, paddingVertical: 4, paddingHorizontal: 10 }}><Text style={{ color: '#fff', fontSize: 12.5, fontWeight: '600' }}>{t.board.save}</Text></Pressable>
            <Pressable onPress={() => setDraft(null)} style={{ paddingVertical: 4, paddingHorizontal: 6 }}><Text style={{ color: c.muted, fontSize: 12.5 }}>{t.c.cancel}</Text></Pressable>
          </View>
        </View>
      ) : null}
      <ScrollView style={{ maxHeight: 600 }} contentContainerStyle={{ gap: 6 }}>
        {col.tasks.map((x) => (
          <Draggable key={x.id} selfZone={`col:${col.key}`} onDrop={(z) => onDrop(x, z)}>
            <Card x={x} subs={subsOf.get(x.id) ?? []} all={all} lists={lists} goals={goals} day={day} lang={lang} onToggle={onToggle} onOpen={onOpen} onMenu={onMenu} />
          </Draggable>
        ))}
        {!col.tasks.length ? <Text style={{ color: c.muted, fontSize: 12.5, padding: 8, textAlign: 'center' }}>{t.board.empty}</Text> : null}
      </ScrollView>
    </DropZone>
  );
}

function Card({ x, subs, all, lists, goals, day, lang, onToggle, onOpen, onMenu }: {
  x: DailyTask; subs: DailyTask[]; all: DailyTask[]; lists: TaskList[]; goals: { id: string; title: string }[]; day: string; lang: string;
  onToggle: (x: DailyTask) => void | Promise<unknown>; onOpen: (x: DailyTask) => void; onMenu: (x: DailyTask) => void;
}) {
  const c = useTheme();
  const { t } = useLang();
  const m = cardMeta(x, subs, all, day);
  const l = lists.find((k) => k.id === x.list_id);
  const g = goals.find((k) => k.id === x.goal_id);
  const toneColor = { overdue: c.danger, today: c.warn, soon: c.primary, later: c.muted, none: c.muted }[m.tone];
  const prio = PRIO_COLOR[x.priority ?? 'medium'];
  return (
    <Pressable onPress={() => onOpen(x)} onLongPress={() => onMenu(x)} accessibilityRole="button"
      style={({ pressed }) => ({ backgroundColor: c.card, borderRadius: 9, padding: 10, gap: 7, opacity: pressed ? 0.85 : 1, borderWidth: 1, borderColor: m.blocked ? c.danger : c.border })}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
        <Pressable onPress={() => onToggle(x)} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: !!x.completed }}
          style={{ width: 18, height: 18, marginTop: 1, borderRadius: 9, borderWidth: 1.6, borderColor: x.completed ? c.success : c.muted, backgroundColor: x.completed ? c.success : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {x.completed ? <Ionicons name="checkmark" size={12} color="#fff" /> : null}
        </Pressable>
        <Text style={{ flex: 1, color: x.completed ? c.muted : c.text, fontSize: 14, fontWeight: '600', textDecorationLine: x.completed ? 'line-through' : 'none' }} numberOfLines={3}>{x.title}</Text>
        <Pressable onPress={() => onMenu(x)} hitSlop={8} accessibilityLabel={t.board.moveTo}>
          <Ionicons name="ellipsis-horizontal" size={16} color={c.muted} />
        </Pressable>
      </View>
      {m.subs ? (
        <View style={{ gap: 3 }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: c.track, overflow: 'hidden' }}>
            <View style={{ width: `${(m.subsDone / m.subs) * 100}%`, height: '100%', backgroundColor: c.success }} />
          </View>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
        <Ionicons name="flag" size={13} color={prio} accessibilityLabel={t.views.prio[x.priority ?? 'medium']} />
        {m.dueLabel ? <Chip icon="calendar-outline" text={fmtDate(m.dueLabel, lang, t.c, true)} color={toneColor} /> : null}
        {x.time ? <Chip icon="time-outline" text={x.time} /> : null}
        {x.minutes ? <Chip icon="hourglass-outline" text={fmtMinutes(x.minutes, t.board.h, t.board.m)} /> : null}
        {m.subs ? <Chip icon="git-branch-outline" text={`${m.subsDone}/${m.subs}`} /> : null}
        {m.blocked ? <Chip icon="lock-closed" text={t.board.blocked} color={c.danger} /> : null}
        {x.notes || x.description ? <Ionicons name="document-text-outline" size={13} color={c.muted} /> : null}
      </View>
      {g || l || x.tags?.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
          {g ? <Chip icon="flag-outline" text={g.title} color={c.primary} /> : null}
          {l ? <Chip text={l.name} color={l.color} /> : null}
          {(x.tags ?? []).slice(0, 3).map((tag) => <Chip key={tag} text={`#${tag}`} />)}
        </View>
      ) : null}
    </Pressable>
  );
}

function Chip({ text, color, icon }: { text: string; color?: string; icon?: keyof typeof Ionicons.glyphMap }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingVertical: 2, paddingHorizontal: 6, borderRadius: 5, backgroundColor: c.soft, maxWidth: 200 }}>
      {icon ? <Ionicons name={icon} size={11} color={color ?? c.muted} /> : null}
      <Text style={{ color: color ?? c.muted, fontSize: 11.5, fontWeight: '600' }} numberOfLines={1}>{text}</Text>
    </View>
  );
}
