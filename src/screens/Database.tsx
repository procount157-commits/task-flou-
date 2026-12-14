import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';

import { TaskDetail } from './taskparts';
import { toPlain } from '@/core/blocks';
import { useLang, useTheme } from '@/ctx/Lang';
import { fmtDate, isDate, today } from '@/lib/dates';
import { db, useEntity, useKV } from '@/lib/db';
import type { TaskList } from '@/lib/types';
import { Text, useFontFamily } from '@/ui/text';

type Tab = 'tasks' | 'goals' | 'habits' | 'journal' | 'pages';
type Cell = { v: string | number; node?: React.ReactNode };
type Col = { k: string; w: number };
type Row = { id: string; title: string; cells: Record<string, Cell>; open: () => void; rename?: (v: string) => void; check?: { on: boolean; flip: () => void } };

const PRIO: Record<string, string> = { high: '#ff3b30', medium: '#ff9500', low: '#8e8e93' };
const STATUS: Record<string, string> = { not_started: '#8e8e93', in_progress: '#0a84ff', completed: '#30d158', cancelled: '#ff453a' };
const NO_LISTS: TaskList[] = [];

// Every kind of record in one place, each as a Notion-like table: sortable columns, search, titles editable in place.
export default function Database() {
  const c = useTheme();
  const { t, lang, dir } = useLang();
  const router = useRouter();
  const [tab, setTab] = useKV<Tab>('db:tab', 'tasks');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ k: string; up: boolean }>({ k: '', up: true });
  const [taskId, setTaskId] = useState<string | null>(null);
  const font = useFontFamily();
  const tasks = useEntity('DailyTask').items;
  const goals = useEntity('Goal').items;
  const habits = useEntity('Habit').items;
  const journal = useEntity('JournalEntry').items;
  const pages = useEntity('Page').items;
  const [lists] = useKV<TaskList[]>('lists', NO_LISTS);
  const d = t.db.cols;

  const tag = (text: string, color: string) => (
    <View style={{ alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, backgroundColor: `${color}26` }}>
      <Text style={{ color, fontSize: 12.5, fontWeight: '600' }}>{text}</Text>
    </View>
  );
  const day = (s?: string) => (isDate(s) ? fmtDate(s!, lang, t.c, true) : '—');
  const bar = (p: number) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: c.soft, overflow: 'hidden' }}><View style={{ width: `${Math.min(100, Math.max(0, p))}%`, height: '100%', backgroundColor: c.success }} /></View>
      <Text style={{ color: c.muted, fontSize: 12 }}>{Math.round(p)}%</Text>
    </View>
  );

  const { cols, rows } = useMemo((): { cols: Col[]; rows: Row[] } => {
    if (tab === 'tasks') {
      const top = tasks.filter((x) => !x.parent_id);
      return {
        cols: [{ k: 'title', w: 300 }, { k: 'date', w: 120 }, { k: 'time', w: 80 }, { k: 'priority', w: 100 }, { k: 'list', w: 130 }, { k: 'done', w: 80 }],
        rows: top.map((x) => {
          const l = lists.find((k) => k.id === x.list_id);
          return {
            id: x.id, title: x.title, open: () => setTaskId(x.id),
            rename: (v) => db.update('DailyTask', x.id, { title: v }),
            check: { on: !!x.completed, flip: () => db.update('DailyTask', x.id, { completed: !x.completed }) },
            cells: {
              date: { v: x.date || '', node: <Text style={{ color: x.date && x.date < today() && !x.completed ? c.danger : c.text, fontSize: 13 }}>{day(x.date)}</Text> },
              time: { v: x.time ?? '' },
              priority: { v: ({ high: 3, medium: 2, low: 1 } as any)[x.priority ?? ''] ?? 0, node: x.priority ? tag(t.views.prio[x.priority], PRIO[x.priority]) : undefined },
              list: { v: l?.name ?? '', node: l ? tag(l.name, l.color) : <Text style={{ color: c.muted, fontSize: 13 }}>{t.tasks.inbox}</Text> },
              done: { v: x.completed ? 1 : 0, node: <Text style={{ color: x.completed ? c.success : c.muted, fontSize: 13 }}>{x.completed ? t.db.yes : t.db.no}</Text> },
            },
          };
        }),
      };
    }
    if (tab === 'goals') {
      return {
        cols: [{ k: 'title', w: 300 }, { k: 'status', w: 130 }, { k: 'level', w: 110 }, { k: 'progress', w: 150 }, { k: 'priority', w: 100 }, { k: 'due', w: 120 }],
        rows: goals.map((g) => ({
          id: g.id, title: g.title, open: () => router.push(`/goal?id=${g.id}` as any),
          rename: (v) => db.update('Goal', g.id, { title: v }),
          cells: {
            status: { v: g.status ?? 'not_started', node: tag(t.goalStatus[g.status ?? 'not_started'], STATUS[g.status ?? 'not_started']) },
            level: { v: g.level, node: <Text style={{ color: c.text, fontSize: 13 }}>{t.level[g.level]}</Text> },
            progress: { v: g.progress ?? 0, node: bar(g.progress ?? 0) },
            priority: { v: ({ high: 3, medium: 2, low: 1 } as any)[g.priority ?? ''] ?? 0, node: g.priority ? tag(t.views.prio[g.priority], PRIO[g.priority]) : undefined },
            due: { v: g.due_date ?? '', node: <Text style={{ color: c.text, fontSize: 13 }}>{day(g.due_date)}</Text> },
          },
        })),
      };
    }
    if (tab === 'habits') {
      return {
        cols: [{ k: 'title', w: 280 }, { k: 'frequency', w: 110 }, { k: 'time', w: 80 }, { k: 'streak', w: 90 }, { k: 'active', w: 90 }],
        rows: habits.map((h: any) => ({
          id: h.id, title: h.title, open: () => router.push('/habits'),
          rename: (v) => db.update('Habit', h.id, { title: v }),
          cells: {
            frequency: { v: h.frequency ?? '', node: <Text style={{ color: c.text, fontSize: 13 }}>{h.frequency === 'daily' ? t.db.daily : t.db.weekly}</Text> },
            time: { v: h.time ?? '' },
            streak: { v: h.streak ?? 0, node: <Text style={{ color: c.text, fontSize: 13 }}>🔥 {h.streak ?? 0}</Text> },
            active: { v: h.is_active === false ? 0 : 1, node: <Text style={{ color: h.is_active === false ? c.muted : c.success, fontSize: 13 }}>{h.is_active === false ? t.db.no : t.db.yes}</Text> },
          },
        })),
      };
    }
    if (tab === 'journal') {
      return {
        cols: [{ k: 'title', w: 320 }, { k: 'date', w: 130 }, { k: 'mood', w: 100 }, { k: 'energy', w: 90 }, { k: 'words', w: 80 }],
        rows: journal.map((j) => {
          const text = [j.content, j.gratitude, j.wins, j.improvements, j.tomorrow_focus].filter(Boolean).join(' ');
          return {
            id: j.id, title: (j.content ?? text).split('\n')[0].slice(0, 90) || '—', open: () => router.push(`/journal?date=${j.date}` as any),
            cells: {
              date: { v: j.date, node: <Text style={{ color: c.text, fontSize: 13 }}>{day(j.date)}</Text> },
              mood: { v: j.mood ?? '', node: <Text style={{ color: c.text, fontSize: 13 }}>{j.mood ? t.mood[j.mood] : '—'}</Text> },
              energy: { v: j.energy ?? 0, node: <Text style={{ color: c.text, fontSize: 13 }}>{j.energy ? '⚡'.repeat(Math.min(5, j.energy)) : '—'}</Text> },
              words: { v: text.split(/\s+/).filter(Boolean).length },
            },
          };
        }),
      };
    }
    return {
      cols: [{ k: 'title', w: 300 }, { k: 'parent', w: 170 }, { k: 'blocks', w: 90 }, { k: 'updated', w: 130 }],
      rows: pages.map((p) => {
        const parent = pages.find((x) => x.id === p.parent_id);
        return {
          id: p.id, title: `${p.icon ?? '📄'} ${p.title || t.pages.untitled}`, open: () => router.push(`/pages?id=${p.id}` as any),
          cells: {
            parent: { v: parent?.title ?? '', node: <Text style={{ color: c.muted, fontSize: 13 }}>{parent ? `${parent.icon ?? ''} ${parent.title}` : '—'}</Text> },
            blocks: { v: p.blocks?.length ?? 0 },
            updated: { v: p.updated_date, node: <Text style={{ color: c.text, fontSize: 13 }}>{day(p.updated_date.slice(0, 10))}</Text> },
            _text: { v: toPlain(p.blocks ?? []) },
          },
        };
      }),
    };
  }, [tab, tasks, goals, habits, journal, pages, lists, lang, t, c]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = needle ? rows.filter((r) => [r.title, ...Object.values(r.cells).map((x) => String(x.v))].join(' ').toLowerCase().includes(needle)) : rows;
    if (sort.k) {
      const val = (r: Row) => (sort.k === 'title' ? r.title : r.cells[sort.k]?.v ?? '');
      out = [...out].sort((a, b) => {
        const x = val(a), y = val(b);
        const n = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), lang);
        return sort.up ? n : -n;
      });
    }
    return out;
  }, [rows, q, sort, lang]);

  const tabs: Tab[] = ['tasks', 'goals', 'habits', 'journal', 'pages'];
  const align = dir === 'rtl' ? 'right' : 'left';
  const cell = (w: number, child: React.ReactNode, key: string) => (
    <View key={key} style={{ width: w, paddingHorizontal: 10, paddingVertical: 8, borderEndWidth: 0.5, borderColor: c.border, justifyContent: 'center' }}>{child}</View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, direction: dir }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 12, gap: 4, paddingVertical: 6 }}>
        {tabs.map((k) => (
          <Pressable key={k} onPress={() => { setTab(k); setSort({ k: '', up: true }); }} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}
            style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: tab === k ? c.soft : 'transparent' }}>
            <Text style={{ color: tab === k ? c.text : c.muted, fontSize: 14, fontWeight: tab === k ? '700' : '500' }}>{t.db.tabs[k]}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginBottom: 6 }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.card, borderRadius: 9, paddingHorizontal: 10 }}>
          <Ionicons name="search" size={16} color={c.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder={t.db.search} placeholderTextColor={c.muted}
            style={{ flex: 1, color: c.text, fontSize: 14, paddingVertical: 8, fontFamily: font, textAlign: align, outlineStyle: 'none' } as any} />
        </View>
        <Text style={{ color: c.muted, fontSize: 13 }}>{shown.length} {t.db.rows}</Text>
      </View>

      <ScrollView style={{ flex: 1 }}>
        <ScrollView horizontal contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 120 }}>
          <View style={{ backgroundColor: c.card, borderRadius: 10, overflow: 'hidden', alignSelf: 'flex-start' }}>
            <View style={{ flexDirection: 'row', borderBottomWidth: 0.5, borderColor: c.border }}>
              {cols.map((col) => cell(col.w, (
                <Pressable onPress={() => setSort((s) => ({ k: col.k, up: s.k === col.k ? !s.up : true }))} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '600' }}>{(d as any)[col.k]}</Text>
                  {sort.k === col.k ? <Ionicons name={sort.up ? 'arrow-up' : 'arrow-down'} size={12} color={c.muted} /> : null}
                </Pressable>
              ), col.k))}
            </View>
            {shown.map((r) => (
              <View key={r.id} style={{ flexDirection: 'row', borderBottomWidth: 0.5, borderColor: c.border }}>
                {cell(cols[0].w, (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {r.check ? (
                      <Pressable onPress={r.check.flip} hitSlop={6} accessibilityRole="checkbox" accessibilityState={{ checked: r.check.on }}
                        style={{ width: 17, height: 17, borderRadius: 4, borderWidth: 1.5, borderColor: r.check.on ? c.success : c.muted, backgroundColor: r.check.on ? c.success : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                        {r.check.on ? <Ionicons name="checkmark" size={12} color="#fff" /> : null}
                      </Pressable>
                    ) : null}
                    {r.rename ? <EditCell value={r.title} onSave={r.rename} /> : <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: 14 }}>{r.title}</Text>}
                    <Pressable onPress={r.open} hitSlop={6} accessibilityRole="button" style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, backgroundColor: c.soft }}>
                      <Ionicons name="open-outline" size={13} color={c.muted} />
                    </Pressable>
                  </View>
                ), 'title')}
                {cols.slice(1).map((col) => {
                  const x = r.cells[col.k];
                  return cell(col.w, x?.node ?? <Text style={{ color: x?.v !== '' && x?.v != null ? c.text : c.muted, fontSize: 13 }}>{x?.v !== '' && x?.v != null ? String(x.v) : '—'}</Text>, col.k);
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      </ScrollView>
      <TaskDetail taskId={taskId} onClose={() => setTaskId(null)} />
    </View>
  );
}

// A title cell that is plain text until edited; the change is saved when the field loses focus.
function EditCell({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const c = useTheme();
  const { dir } = useLang();
  const font = useFontFamily();
  const [v, setV] = useState(value);
  React.useEffect(() => setV(value), [value]);
  return (
    <TextInput value={v} onChangeText={setV} onBlur={() => { if (v.trim() && v !== value) onSave(v.trim()); else setV(value); }} onSubmitEditing={(e) => (e.target as any)?.blur?.()}
      style={{ flex: 1, color: c.text, fontSize: 14, fontFamily: font, textAlign: dir === 'rtl' ? 'right' : 'left', paddingVertical: 2, outlineStyle: 'none' } as any} />
  );
}
