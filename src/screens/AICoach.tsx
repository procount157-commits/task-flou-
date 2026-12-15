import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { useLang, useTheme } from '@/ctx/Lang';
import { lastDays, monthKey, today } from '@/lib/dates';
import { useEntity, useKV } from '@/lib/db';
import { ACTION_RULES, AssistantAction, noteBlocks, parseAssistant, sameTitle } from '@/core/assistant';
import { block } from '@/core/blocks';
import { db } from '@/lib/db';
import { autoSyncTask } from '@/lib/devicecal';
import { InvokeLLM, NoKeyError } from '@/lib/integrations';
import { goalProgress, money } from '@/lib/logic';
import { commitment, goalStats, habitStats, taskStats } from '@/lib/stats';
import type { Mood } from '@/lib/types';
import { Badge, Btn, Chips, IconBtn, Input, PomodoroBar, Row, Txt, notice } from '@/ui/kit';
import { VoiceToText } from '@/ui/shared';

type Msg = { role: 'user' | 'assistant'; content: string; actions?: AssistantAction[]; applied?: boolean[] };
const MOOD_SCORE: Record<Mood, number> = { terrible: 1, bad: 2, okay: 3, good: 4, great: 5 };

export default function AICoach() {
  const c = useTheme();
  const { t, dir } = useLang();
  const goals = useEntity('Goal').items;
  const tasks = useEntity('DailyTask').items;
  const habits = useEntity('Habit').items;
  const logs = useEntity('HabitLog').items;
  const txs = useEntity('Transaction').items;
  const journal = useEntity('JournalEntry').items;
  const activity = useEntity('ActivityLog').items;
  const [messages, setMessages] = useKV<Msg[]>('coach:messages', []);
  const [text, setText] = useState('');
  // a goal page can open the assistant with a request ready to send
  const { ask: preset } = useLocalSearchParams<{ ask?: string }>();
  useEffect(() => { if (preset) setText(preset); }, [preset]);
  const [busy, setBusy] = useState(false);
  const scroller = useRef<ScrollView>(null);
  const day = today();
  const [report] = useKV<string>(`dayreport:${day}`, '');

  // Everything the model is told about the user: plain numbers and a few named examples per area.
  const context = () => {
    const ts = taskStats(tasks);
    const gs = goalStats(goals);
    const hs = habitStats(habits, logs);
    const income = txs.filter((x) => x.type === 'income').reduce((s, x) => s + x.amount, 0);
    const expense = txs.filter((x) => x.type === 'expense').reduce((s, x) => s + x.amount, 0);
    const byCat: Record<string, number> = {};
    for (const x of txs) if (x.type === 'expense') byCat[x.category ?? 'other'] = (byCat[x.category ?? 'other'] ?? 0) + x.amount;
    const moods = journal.filter((j) => j.mood).map((j) => MOOD_SCORE[j.mood!]);
    const week = new Set(lastDays(7));
    const pending = tasks.filter((x) => !x.parent_id && !x.completed);
    return [
      `Date: ${day}`,
      `GOALS: total ${gs.total}, completed ${gs.done}, in progress ${gs.active}, average progress ${gs.avg}%.`,
      ...gs.byLevel.filter((l) => l.count).map((l) => `  level ${l.level}: ${l.count} goals, avg ${l.value}%`),
      ...goals.slice(0, 40).map((g) => `  - "${g.title}" [${g.level}, ${g.status ?? 'not_started'}, ${goalProgress(g, goals)}%${g.due_date ? `, due ${g.due_date}` : ''}]`),
      `TASKS: total ${ts.total}, done ${ts.done} (${ts.rate}%), pending ${pending.length}, pending high-priority ${pending.filter((x) => x.priority === 'high').length}, today's completion ${ts.todayRate}%, done in last 7 days ${tasks.filter((x) => x.completed && week.has(x.date)).length}.`,
      ...pending.slice(0, 40).map((x) => `  - pending "${x.title}" [${x.priority ?? 'medium'}, ${x.date}${x.time ? ` ${x.time}` : ''}${x.minutes ? `, ${x.minutes}m` : ''}]`),
      `ALL GOAL TITLES (for linking): ${goals.filter((g) => g.status !== 'cancelled').map((g) => `"${g.title}" (${g.level})`).join('; ')}`,
      `HABITS: active ${hs.active}, best streak ${hs.bestStreak}, done today ${hs.doneToday}.`,
      ...habits.map((h) => `  - "${h.title}": streak ${h.streak ?? 0}, 60-day consistency ${commitment(h, logs, 60)}%, 7-day ${commitment(h, logs, 7)}%`),
      `FINANCE (SAR): income ${money(income)}, expenses ${money(expense)}, net ${money(income - expense)}, transactions ${txs.length}, this month expenses ${money(txs.filter((x) => x.type === 'expense' && monthKey(x.date) === monthKey(day)).reduce((s, x) => s + x.amount, 0))}.`,
      ...Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `  - ${k}: ${money(v)}`),
      `TODAY'S HOURLY ACTIVITY LOG: ${activity.filter((a) => a.date === day).map((a) => `${a.time} ${a.text ?? '(voice note)'}`).join(' | ') || 'none'}`,
      report ? `TODAY'S ANALYSIS: ${report}` : '',
      `JOURNAL: ${journal.length} entries, average mood ${moods.length ? (moods.reduce((a, b) => a + b, 0) / moods.length).toFixed(1) : 'n/a'} / 5.`,
    ].join('\n');
  };

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    const next: Msg[] = [...messages, { role: 'user', content: q }];
    await setMessages(next);
    setText('');
    setBusy(true);
    setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);
    let reply: string;
    try {
      reply = await InvokeLLM([{ role: 'system', content: `${t.coach.system}\n${ACTION_RULES(day)}\n\n${context()}` }, ...next.slice(-10).map(({ role, content }) => ({ role, content }))]);
    } catch (e) {
      if (e instanceof NoKeyError) reply = `${t.coach.localNote}\n\n${context()}`;
      else {
        notice(String((e as Error)?.message ?? e), t.c.aiError);
        setBusy(false);
        return;
      }
    }
    const parsed = parseAssistant(reply);
    await setMessages([...next, { role: 'assistant', content: parsed.text || '✓', ...(parsed.actions.length ? { actions: parsed.actions, applied: parsed.actions.map(() => false) } : {}) }]);
    setBusy(false);
    setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);
  };

  // Applies the approved actions of one reply; each returns false when its target cannot be found.
  const apply = async (index: number, which: number[]) => {
    const m = messages[index];
    if (!m?.actions) return;
    const applied = [...(m.applied ?? m.actions.map(() => false))];
    // goals made earlier in this same batch count too, so a whole tree with its tasks lands linked
    const made: { title: string; id: string }[] = [];
    const goalId = (title?: string) => (title ? (made.find((g) => sameTitle(g.title, title)) ?? goals.find((g) => sameTitle(g.title, title)))?.id : undefined);
    const RANK: Record<AssistantAction['type'], number> = { goal: 0, habit: 1, task: 2, note: 3, move: 4, done: 5 };
    const LV = ['life', 'ten_years', 'three_years', 'one_year', 'three_months', 'one_month', 'one_week'];
    which = [...which].sort((x, y) => {
      const a = m.actions![x], b = m.actions![y];
      return RANK[a.type] - RANK[b.type] || (a.type === 'goal' && b.type === 'goal' ? LV.indexOf(a.level) - LV.indexOf(b.level) : 0) || x - y;
    });
    const findTask = (title: string) => tasks.find((x) => !x.completed && !x.parent_id && sameTitle(x.title, title));
    let failed = 0;
    for (const i of which) {
      const a = m.actions[i];
      if (applied[i]) continue;
      try {
        if (a.type === 'task') {
          const made = await db.create('DailyTask', { title: a.title, date: a.date, time: a.time, minutes: a.minutes, priority: a.priority ?? 'medium', goal_id: goalId(a.goal), completed: false });
          if (a.steps?.length) await db.bulkCreate('DailyTask', a.steps.map((title, k) => ({ title, date: a.date, parent_id: made.id, order: k, completed: false })));
          if (a.time) autoSyncTask(made.id);
        } else if (a.type === 'note') {
          await db.create('Page', { title: a.title, icon: '📝', blocks: noteBlocks(a.lines).map((b) => ({ ...block(b.type, b.text), ...('checked' in b ? { checked: b.checked } : {}) })) });
        } else if (a.type === 'goal') {
          const parent = goalId(a.parent);
          const g = await db.create('Goal', { title: a.title, level: a.level, parent_id: parent, auto_progress: true, due_date: a.due_date, description: a.description, target_value: a.target_value, unit: a.unit, current_value: a.target_value ? 0 : undefined, status: 'not_started', progress: 0, priority: 'medium' });
          made.push({ title: a.title, id: g.id });
        } else if (a.type === 'habit') {
          await db.create('Habit', { title: a.title, time: a.time, daily_count: a.daily_count ?? 1, minutes: a.minutes, goal_id: goalId(a.goal), frequency: 'daily', repeat_days: [], start_date: day, is_active: true, streak: 0 });
        } else if (a.type === 'done' || a.type === 'move') {
          const task = findTask(a.task);
          if (!task) { failed++; continue; }
          await db.update('DailyTask', task.id, a.type === 'done' ? { completed: true } : { date: a.date, ...(a.time ? { time: a.time } : {}) });
        }
        applied[i] = true;
      } catch {
        failed++;
      }
    }
    await setMessages(messages.map((x, k) => (k === index ? { ...x, applied } : x)));
    notice(failed ? t.coach.someFailed.replace('{n}', String(failed)) : t.coach.applied);
  };

  const describe = (a: AssistantAction) =>
    a.type === 'task' ? `✅ ${a.title} · ${a.date}${a.time ? ` ${a.time}` : ''}${a.goal ? ` · 🎯 ${a.goal}` : ''}${a.steps?.length ? ` · ${a.steps.length} ${t.coach.steps}` : ''}`
    : a.type === 'note' ? `📝 ${a.title} · ${a.lines.length} ${t.coach.lines}`
    : a.type === 'goal' ? `🎯 ${a.title} · ${t.level[a.level]}${a.parent ? ` ↑ ${a.parent}` : ''}${a.due_date ? ` · ${a.due_date}` : ''}`
    : a.type === 'habit' ? `🔥 ${a.title}${a.time ? ` · ${a.time}` : ''}${a.daily_count && a.daily_count > 1 ? ` · ×${a.daily_count}` : ''}`
    : a.type === 'done' ? `☑️ ${t.coach.markDone}: ${a.task}`
    : `↪️ ${a.task} → ${a.date}${a.time ? ` ${a.time}` : ''}`;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90} style={{ flex: 1, backgroundColor: c.bg, direction: dir }}>
      <PomodoroBar />
      <Row wrap gap={6} style={{ padding: 10 }}>
        <Badge text={`🎯 ${goals.length}`} />
        <Badge text={`🔥 ${habits.length}`} />
        <Badge text={`✅ ${tasks.filter((x) => x.date === day && !x.parent_id).length}`} />
        <Badge text={`💰 ${txs.length}`} />
        <View style={{ flex: 1 }} />
        {messages.length ? <IconBtn icon="🧹" label={t.c.delete} onPress={() => setMessages([])} /> : null}
      </Row>
      <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 8, maxWidth: 900, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        {!messages.length ? (
          <>
            <Txt v="muted">🤖 {t.coach.welcome}</Txt>
            <Chips options={t.coach.quick.map((q) => ({ value: q, label: q }))} value={null} onChange={ask} />
          </>
        ) : null}
        {messages.map((m, i) => (
          <View key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '88%', backgroundColor: m.role === 'user' ? c.primary : c.card, borderRadius: 14, padding: 10, borderWidth: m.role === 'user' ? 0 : 1, borderColor: c.border }}>
            <Txt color={m.role === 'user' ? c.onPrimary : c.text}>{m.content}</Txt>
            {m.actions?.length ? (
              <View style={{ gap: 6, marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderColor: c.border }}>
                <Txt v="small" style={{ fontWeight: '600' }}>{t.coach.proposed}</Txt>
                {m.actions.map((a, k) => (
                  <Row key={k} gap={6}>
                    <Txt style={{ flex: 1 }} v="small" color={m.applied?.[k] ? c.success : c.text}>{m.applied?.[k] ? '✓ ' : ''}{describe(a)}</Txt>
                    {!m.applied?.[k] ? <Btn small kind="ghost" title={t.coach.do} onPress={() => apply(i, [k])} /> : null}
                  </Row>
                ))}
                {m.applied?.some((x) => !x) ? <Btn small title={`${t.coach.doAll} (${m.applied.filter((x) => !x).length})`} onPress={() => apply(i, m.actions!.map((_, k) => k))} /> : null}
              </View>
            ) : null}
          </View>
        ))}
        {busy ? <Txt v="muted">🤖 {t.coach.thinking}</Txt> : null}
      </ScrollView>
      {messages.length ? (
        <View style={{ paddingHorizontal: 10 }}>
          <Chips scroll options={t.coach.quick.map((q) => ({ value: q, label: q }))} value={null} onChange={ask} />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, padding: 10 }}>
        <VoiceToText compact onText={(v) => v && setText((p) => [p, v].filter(Boolean).join(' '))} />
        <View style={{ flex: 1 }}><Input placeholder={t.coach.ph} value={text} onChangeText={setText} multiline style={{ minHeight: 44, maxHeight: 120 }} /></View>
        <Btn title={t.c.send} onPress={() => ask(text)} disabled={!text.trim()} loading={busy} />
      </View>
    </KeyboardAvoidingView>
  );
}
