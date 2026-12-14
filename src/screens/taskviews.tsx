import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { useLang, useTheme } from '@/ctx/Lang';
import { fmtDate, isDate } from '@/lib/dates';
import type { DailyTask, TaskList } from '@/lib/types';
import { Text } from '@/ui/text';

export type ViewKind = 'list' | 'board' | 'table';
export type GroupBy = 'section' | 'priority' | 'list';
export type TaskSection = { key: string; title: string; danger?: boolean; data: DailyTask[] };

const PRIO_COLOR: Record<string, string> = { high: '#ff3b30', medium: '#ff9500', low: '#8e8e93' };

// The Notion-style switch between the three ways of looking at the same tasks.
export function ViewSwitch({ value, onChange, onAdd }: { value: ViewKind; onChange: (v: ViewKind) => void; onAdd?: () => void }) {
  const c = useTheme();
  const { t, dir } = useLang();
  const items: { k: ViewKind; icon: keyof typeof Ionicons.glyphMap }[] = [
    { k: 'list', icon: 'list-outline' },
    { k: 'board', icon: 'albums-outline' },
    { k: 'table', icon: 'grid-outline' },
  ];
  return (
    <View style={{ direction: dir, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingBottom: 6 }}>
      {items.map(({ k, icon }) => {
        const on = value === k;
        return (
          <Pressable key={k} onPress={() => onChange(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 7, backgroundColor: on ? c.soft : 'transparent' }}>
            <Ionicons name={icon} size={15} color={on ? c.text : c.muted} />
            <Text style={{ color: on ? c.text : c.muted, fontSize: 13.5, fontWeight: on ? '700' : '500' }}>{t.views[k]}</Text>
          </Pressable>
        );
      })}
      {onAdd ? (
        <>
          <View style={{ flex: 1 }} />
          <Pressable onPress={onAdd} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 6, backgroundColor: c.primary }}>
            <Ionicons name="add" size={16} color="#fff" />
            <Text style={{ color: '#fff', fontSize: 13.5, fontWeight: '600' }}>{t.today.addTask}</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

function Check({ task, onToggle }: { task: DailyTask; onToggle: (x: DailyTask) => void }) {
  const c = useTheme();
  const color = PRIO_COLOR[task.priority ?? ''] ?? c.muted;
  return (
    <Pressable onPress={() => onToggle(task)} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: !!task.completed }}
      style={{ width: 18, height: 18, borderRadius: 5, borderWidth: 1.6, borderColor: task.completed ? c.muted : color, backgroundColor: task.completed ? c.muted : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {task.completed ? <Ionicons name="checkmark" size={13} color="#fff" /> : null}
    </Pressable>
  );
}

// Notion's "group by": the same open tasks regrouped by priority or by list; done tasks keep their own group.
export function regroup(sections: TaskSection[], by: GroupBy, lists: TaskList[], t: any): TaskSection[] {
  if (by === 'section') return sections;
  const done = sections.filter((s) => s.key === 'done' || s.key === 'alldone');
  const seen = new Set<string>();
  const open = sections.filter((s) => !done.includes(s)).flatMap((s) => s.data).filter((x) => !seen.has(x.id) && seen.add(x.id));
  const groups: TaskSection[] = by === 'priority'
    ? (['high', 'medium', 'low'] as const).map((p) => ({ key: `p:${p}`, title: t.views.prio[p], data: open.filter((x) => x.priority === p) }))
      .concat([{ key: 'p:none', title: t.tasks.noPrio, data: open.filter((x) => !x.priority) }])
    : lists.map((l) => ({ key: `l:${l.id}`, title: l.name, data: open.filter((x) => x.list_id === l.id) }))
      .concat([{ key: 'l:none', title: t.tasks.inbox, data: open.filter((x) => !x.list_id || !lists.some((l) => l.id === x.list_id)) }]);
  return [...groups, ...done];
}

export function GroupSwitch({ value, onChange }: { value: GroupBy; onChange: (v: GroupBy) => void }) {
  const c = useTheme();
  const { t, dir } = useLang();
  return (
    <View style={{ direction: dir, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, paddingBottom: 4 }}>
      <Text style={{ color: c.muted, fontSize: 12.5 }}>{t.views.groupBy}</Text>
      {(['section', 'priority', 'list'] as GroupBy[]).map((k) => (
        <Pressable key={k} onPress={() => onChange(k)} accessibilityRole="button" accessibilityState={{ selected: value === k }}
          style={{ paddingVertical: 3, paddingHorizontal: 8, borderRadius: 6, backgroundColor: value === k ? c.soft : 'transparent' }}>
          <Text style={{ color: value === k ? c.text : c.muted, fontSize: 12.5, fontWeight: value === k ? '700' : '500' }}>{t.views.groups[k]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Board: one column per section, cards inside, scrolled sideways.
export function BoardView({ sections, onToggle, onOpen, lists }: { sections: TaskSection[]; onToggle: (x: DailyTask) => void; onOpen: (x: DailyTask) => void; lists: TaskList[] }) {
  const c = useTheme();
  const { t, lang, dir } = useLang();
  return (
    <ScrollView horizontal style={{ flex: 1, direction: dir }} contentContainerStyle={{ padding: 12, gap: 10, alignItems: 'flex-start' }}>
      {sections.map((s) => (
        <View key={s.key} style={{ width: 270, backgroundColor: c.soft, borderRadius: 12, padding: 8, gap: 6, maxHeight: '100%' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, paddingVertical: 2 }}>
            <Text style={{ color: s.danger ? c.danger : c.text, fontSize: 14, fontWeight: '700', flex: 1 }} numberOfLines={1}>{s.title}</Text>
            <Text style={{ color: c.muted, fontSize: 13 }}>{s.data.length}</Text>
          </View>
          <ScrollView style={{ maxHeight: 560 }} contentContainerStyle={{ gap: 6 }}>
            {s.data.map((x) => {
              const l = lists.find((k) => k.id === x.list_id);
              return (
                <Pressable key={x.id} onPress={() => onOpen(x)} accessibilityRole="button"
                  style={{ backgroundColor: c.card, borderRadius: 9, padding: 10, gap: 6, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 }}>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                    <Check task={x} onToggle={onToggle} />
                    <Text style={{ flex: 1, color: x.completed ? c.muted : c.text, fontSize: 14.5, fontWeight: '600', textDecorationLine: x.completed ? 'line-through' : 'none' }}>{x.title}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {isDate(x.date) ? <Tag text={fmtDate(x.date, lang, t.c, true)} /> : null}
                    {x.time ? <Tag text={x.time} /> : null}
                    {l ? <Tag text={l.name} color={l.color} /> : null}
                  </View>
                </Pressable>
              );
            })}
            {!s.data.length ? <Text style={{ color: c.muted, fontSize: 13, padding: 6 }}>—</Text> : null}
          </ScrollView>
        </View>
      ))}
    </ScrollView>
  );
}

function Tag({ text, color }: { text: string; color?: string }) {
  const c = useTheme();
  return (
    <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, backgroundColor: color ? `${color}22` : c.soft }}>
      <Text style={{ color: color ?? c.muted, fontSize: 12, fontWeight: '600' }}>{text}</Text>
    </View>
  );
}

// Table: one row per task with Notion-like property columns; wide screens see it all, phones scroll sideways.
export function TableView({ sections, onToggle, onOpen, lists, subsOf }: { sections: TaskSection[]; onToggle: (x: DailyTask) => void; onOpen: (x: DailyTask) => void; lists: TaskList[]; subsOf: Map<string, DailyTask[]> }) {
  const c = useTheme();
  const { t, lang, dir } = useLang();
  const cols = [
    { k: 'title', w: 300 },
    { k: 'date', w: 120 },
    { k: 'time', w: 80 },
    { k: 'priority', w: 100 },
    { k: 'list', w: 130 },
    { k: 'steps', w: 80 },
  ] as const;
  const cell = (w: number, child: React.ReactNode, key: string) => (
    <View key={key} style={{ width: w, paddingHorizontal: 10, paddingVertical: 9, borderEndWidth: 0.5, borderColor: c.border, justifyContent: 'center' }}>{child}</View>
  );
  const head = (
    <View style={{ flexDirection: 'row', borderBottomWidth: 0.5, borderColor: c.border }}>
      {cols.map((col) => cell(col.w, <Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '600' }}>{t.views.cols[col.k]}</Text>, col.k))}
    </View>
  );
  return (
    <ScrollView style={{ flex: 1, direction: dir }}>
      <ScrollView horizontal contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 100 }}>
        <View>
          {sections.map((s) => (
            <View key={s.key} style={{ marginTop: 14 }}>
              <Text style={{ color: s.danger ? c.danger : c.muted, fontSize: 13, fontWeight: '700', paddingHorizontal: 4, paddingBottom: 6 }}>{s.title} · {s.data.length}</Text>
              <View style={{ backgroundColor: c.card, borderRadius: 10, overflow: 'hidden' }}>
                {head}
                {s.data.map((x) => {
                  const l = lists.find((k) => k.id === x.list_id);
                  const subs = subsOf.get(x.id) ?? [];
                  return (
                    <Pressable key={x.id} onPress={() => onOpen(x)} accessibilityRole="button" style={{ flexDirection: 'row', borderBottomWidth: 0.5, borderColor: c.border }}>
                      {cell(cols[0].w, (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Check task={x} onToggle={onToggle} />
                          <Text numberOfLines={1} style={{ flex: 1, color: x.completed ? c.muted : c.text, fontSize: 14, textDecorationLine: x.completed ? 'line-through' : 'none' }}>{x.title}</Text>
                        </View>
                      ), 'title')}
                      {cell(cols[1].w, <Text style={{ color: c.text, fontSize: 13 }}>{isDate(x.date) ? fmtDate(x.date, lang, t.c, true) : '—'}</Text>, 'date')}
                      {cell(cols[2].w, <Text style={{ color: c.text, fontSize: 13 }}>{x.time ?? '—'}</Text>, 'time')}
                      {cell(cols[3].w, x.priority && x.priority !== 'none' as any ? <Tag text={t.views.prio[x.priority as 'high' | 'medium' | 'low'] ?? x.priority} color={PRIO_COLOR[x.priority]} /> : <Text style={{ color: c.muted }}>—</Text>, 'priority')}
                      {cell(cols[4].w, l ? <Tag text={l.name} color={l.color} /> : <Text style={{ color: c.muted, fontSize: 13 }}>{t.tasks.inbox}</Text>, 'list')}
                      {cell(cols[5].w, <Text style={{ color: c.muted, fontSize: 13 }}>{subs.length ? `${subs.filter((k) => k.completed).length}/${subs.length}` : '—'}</Text>, 'steps')}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </ScrollView>
  );
}
