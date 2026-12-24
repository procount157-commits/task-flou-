import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import { useDesk, useLang, useTheme } from '@/ctx/Lang';
import { lastDays, monthKey, today } from '@/lib/dates';
import { useEntity, useKV } from '@/lib/db';
import { ACTION_RULES, AssistantAction, noteBlocks, parseAssistant, sameTitle } from '@/core/assistant';
import { block, newId } from '@/core/blocks';
import { db } from '@/lib/db';
import { autoSyncTask } from '@/lib/devicecal';
import { ASSISTANT_ROLE, Chat, Msg, Step, adopt, history, saveChat, titleOf } from '@/core/chats';
import { plainText, visiblePart } from '@/core/markdown';
import { AISettings, GenerateSpeech, InvokeLLM, NoKeyError, agentChat, aiUsed, getAI, localAlive, modelName } from '@/lib/integrations';
import { goalProgress, money } from '@/lib/logic';
import { commitment, goalStats, habitStats, taskStats } from '@/lib/stats';
import type { Mood } from '@/lib/types';
import AssistantMemory from '@/screens/AssistantMemory';
import { Btn, Chips, Input, PomodoroBar, Row, Sheet, Txt, confirm, notice } from '@/ui/kit';
import { EmailCard } from '@/ui/EmailCard';
import { Markdown } from '@/ui/Markdown';
import { VoiceToText } from '@/ui/shared';

const MOOD_SCORE: Record<Mood, number> = { terrible: 1, bad: 2, okay: 3, good: 4, great: 5 };

export default function AICoach() {
  const c = useTheme();
  const { t, dir, lang } = useLang();
  const desk = useDesk();
  const w = t.coach.chat;
  const goals = useEntity('Goal').items;
  const tasks = useEntity('DailyTask').items;
  const habits = useEntity('Habit').items;
  const logs = useEntity('HabitLog').items;
  const txs = useEntity('Transaction').items;
  const journal = useEntity('JournalEntry').items;
  const activity = useEntity('ActivityLog').items;
  // conversations stay on this device: they quote project files, which do not belong in the cloud sync
  const [saved, setSaved] = useKV<Chat[] | null>('coach:chats', null);
  const [old] = useKV<Msg[]>('coach:messages', []);
  const chats = adopt(saved, old, today());
  const [chatId, setChatId] = useState<string>(newId);
  const chat = chats.find((x) => x.id === chatId);
  const messages = chat?.messages ?? [];
  // read when a reply lands, so a chat deleted or renewed meanwhile is not overwritten with an old list
  const latest = useRef(chats);
  latest.current = chats;
  const store = (id: string, list: Msg[]) => {
    const next = saveChat(latest.current, { id, title: titleOf(list), at: new Date().toISOString(), messages: list });
    latest.current = next;
    return setSaved(next);
  };
  const [view, setView] = useState<'chat' | 'memory'>('chat');
  const [drawer, setDrawer] = useState(false);
  const [effort, setEffort] = useKV<'low' | 'medium' | 'high'>('coach:effort', 'medium');
  const [model, setModel] = useKV<string>('coach:model', 'sonnet');
  const [live, setLive] = useState<{ id: string; text: string; steps: Step[] } | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const [text, setText] = useState('');
  // a goal page can open the assistant with a request ready to send
  const { ask: preset } = useLocalSearchParams<{ ask?: string }>();
  useEffect(() => { if (preset) setText(preset); }, [preset]);
  // which model will answer: the subscription bridge when it is up, else the key or the services
  const [route, setRoute] = useState<{ via: 'local' | 'claude' | 'service' | 'none'; model: string } | null>(null);
  useEffect(() => {
    let live = true;
    getAI().then(async (ai: AISettings) => {
      const r = (await localAlive(ai.localUrl, ai.localToken))
        ? { via: 'local' as const, model: ai.localModel }
        : ai.claudeKey ? { via: 'claude' as const, model: ai.claudeModel } : ai.apiKey || ai.fallbackKey ? { via: 'service' as const, model: ai.model } : { via: 'none' as const, model: '' };
      if (live) setRoute(r);
    });
    return () => { live = false; };
  }, [messages.length]);
  const viaLabel = (via: string) => (t.coach.via as Record<string, string>)[via] ?? via;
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

  const down = () => setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);

  const ask = async (question: string, before: Msg[] = messages) => {
    const q = question.trim();
    if (!q || busy) return;
    const id = chatId;
    const next: Msg[] = [...before, { role: 'user', content: q }];
    await store(id, next);
    setText('');
    setBusy(true);
    down();
    const steps: Step[] = [];
    let got = '';
    const finish = async (reply: string, extra: Partial<Msg>) => {
      const parsed = parseAssistant(reply);
      await store(id, [...next, { role: 'assistant', content: parsed.text || '✓', ...(steps.length ? { steps } : {}), ...extra, ...(parsed.actions.length ? { actions: parsed.actions, applied: parsed.actions.map(() => false) } : {}) }]);
    };
    const ai = await getAI();
    try {
      if (await localAlive(ai.localUrl, ai.localToken, true)) {
        const ctl = (abort.current = new AbortController());
        setLive({ id, text: '', steps: [] });
        const now = new Date().toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
        // the screen is redrawn a few times a second, not once per word
        let due = 0;
        const show = (force = false) => {
          if (!force && Date.now() < due) return;
          due = Date.now() + 120;
          setLive({ id, text: visiblePart(got), steps: [...steps] });
        };
        try {
          await agentChat(ai.localUrl, ai.localToken, { model, effort, messages: [{ role: 'system', content: `${ASSISTANT_ROLE(day, now)}\n${ACTION_RULES(day)}\n\n# APP DATA\n${context()}` }, ...history(next)] }, (e) => {
            if (e.t === 'delta') { got += e.text; show(); }
            // words said before a tool runs are a passing remark; the answer proper starts after it
            else if (e.t === 'tool') { steps.push({ name: e.name, detail: e.detail }); got = ''; show(true); }
            else if (e.t === 'done') got = e.text;
            if (e.t === 'done') finish(got, { model: e.model, via: 'local', ...(e.remembered?.length ? { remembered: e.remembered } : {}) });
          }, ctl.signal);
        } catch (e) {
          const part = visiblePart(got);
          if (!ctl.signal.aborted && !part) throw e;
          // stopped by the person, or cut off half way: what arrived is kept and marked
          if (part) await finish(part, { model, via: 'local', stopped: ctl.signal.aborted, ...(ctl.signal.aborted ? {} : { cut: true }) });
        }
      } else {
        let reply: string;
        try {
          reply = await InvokeLLM([{ role: 'system', content: `${t.coach.system}\n${ACTION_RULES(day)}\n\n${context()}` }, ...history(next, 16_000)]);
        } catch (e) {
          if (!(e instanceof NoKeyError)) throw e;
          reply = `${t.coach.localNote}\n\n${context()}`;
        }
        const used = aiUsed();
        await finish(reply, used ? { model: used.model, via: used.via } : {});
      }
    } catch (e) {
      notice(String((e as Error)?.message ?? e), t.c.aiError);
    } finally {
      abort.current = null;
      setLive(null);
      setBusy(false);
      down();
    }
  };
  // the last question once more, without the answer it got
  const again = () => {
    const at = messages.map((m) => m.role).lastIndexOf('user');
    if (at >= 0) ask(messages[at].content, messages.slice(0, at));
  };
  const copy = async (v: string) => {
    try { await navigator.clipboard.writeText(v); notice(w.copied); } catch (e) { notice(String(e), t.c.error); }
  };

  // Applies the approved actions of one reply; each returns false when its target cannot be found.
  const apply = async (index: number, which: number[]) => {
    const m = messages[index];
    if (!m?.actions) return;
    const applied = [...(m.applied ?? m.actions.map(() => false))];
    // goals made earlier in this same batch count too, so a whole tree with its tasks lands linked
    const made: { title: string; id: string }[] = [];
    const goalId = (title?: string) => (title ? (made.find((g) => sameTitle(g.title, title)) ?? goals.find((g) => sameTitle(g.title, title)))?.id : undefined);
    const RANK: Record<AssistantAction['type'], number> = { goal: 0, habit: 1, task: 2, note: 3, move: 4, done: 5, email: 6 };
    const LV = ['life', 'ten_years', 'three_years', 'one_year', 'three_months', 'one_month', 'one_week'];
    which = [...which].sort((x, y) => {
      const a = m.actions![x], b = m.actions![y];
      return RANK[a.type] - RANK[b.type] || (a.type === 'goal' && b.type === 'goal' ? LV.indexOf(a.level) - LV.indexOf(b.level) : 0) || x - y;
    });
    const findTask = (title: string) => tasks.find((x) => !x.completed && !x.parent_id && sameTitle(x.title, title));
    let failed = 0;
    for (const i of which) {
      const a = m.actions[i];
      if (applied[i] || a.type === 'email') continue;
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
    await store(chatId, messages.map((x, k) => (k === index ? { ...x, applied } : x)));
    notice(failed ? t.coach.someFailed.replace('{n}', String(failed)) : t.coach.applied);
  };

  const describe = (a: Exclude<AssistantAction, { type: 'email' }>) =>
    a.type === 'task' ? `✅ ${a.title} · ${a.date}${a.time ? ` ${a.time}` : ''}${a.goal ? ` · 🎯 ${a.goal}` : ''}${a.steps?.length ? ` · ${a.steps.length} ${t.coach.steps}` : ''}`
    : a.type === 'note' ? `📝 ${a.title} · ${a.lines.length} ${t.coach.lines}`
    : a.type === 'goal' ? `🎯 ${a.title} · ${t.level[a.level]}${a.parent ? ` ↑ ${a.parent}` : ''}${a.due_date ? ` · ${a.due_date}` : ''}`
    : a.type === 'habit' ? `🔥 ${a.title}${a.time ? ` · ${a.time}` : ''}${a.daily_count && a.daily_count > 1 ? ` · ×${a.daily_count}` : ''}`
    : a.type === 'done' ? `☑️ ${t.coach.markDone}: ${a.task}`
    : `↪️ ${a.task} → ${a.date}${a.time ? ` ${a.time}` : ''}`;

  // read from the newest list: another card may have been sent while this one was on its way
  const mark = (index: number, k: number, action: AssistantAction) => {
    const list = latest.current.find((x) => x.id === chatId)?.messages ?? messages;
    return store(chatId, list.map((x, n) => (n === index ? { ...x, actions: x.actions?.map((a, j) => (j === k ? action : a)), applied: x.actions?.map((_, j) => j === k || !!x.applied?.[j]) } : x)));
  };
  const waiting = (m: Msg) => m.actions?.filter((a, k) => a.type !== 'email' && !m.applied?.[k]).length ?? 0;
  const go = (id: string) => { setChatId(id); setView('chat'); setDrawer(false); down(); };
  const toolLabel = (x: Step) => `${(w.tool as Record<string, string>)[x.name] ?? x.name} ${x.detail}`.trim();
  const list = (
    <View style={{ gap: 4 }}>
      {[
        { k: 'new', icon: 'create-outline' as const, label: w.newChat, on: view === 'chat' && !chat, press: () => go(newId()) },
        { k: 'mem', icon: 'library-outline' as const, label: w.memory, on: view === 'memory', press: () => { setView('memory'); setDrawer(false); } },
      ].map((x) => (
        <Pressable key={x.k} onPress={x.press} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 8, backgroundColor: x.on ? c.soft : undefined }}>
          <Ionicons name={x.icon} size={17} color={c.primary} /><Txt style={{ fontWeight: '600' }}>{x.label}</Txt>
        </Pressable>
      ))}
      <Txt v="small" style={{ marginTop: 10, paddingHorizontal: 10 }}>{chats.length ? w.chats : w.noChats}</Txt>
      {chats.map((x) => (
        <Row key={x.id} gap={0} style={{ borderRadius: 8, backgroundColor: view === 'chat' && x.id === chatId ? c.soft : undefined }}>
          <Pressable onPress={() => go(x.id)} accessibilityRole="button" style={{ flex: 1, padding: 10 }}><Txt numberOfLines={1} style={{ fontSize: 13.5 }}>{x.title || w.newChat}</Txt></Pressable>
          <Pressable hitSlop={6} accessibilityRole="button" accessibilityLabel={t.c.delete} style={{ padding: 8 }} disabled={live?.id === x.id}
            onPress={() => confirm(w.delChat, () => { latest.current = latest.current.filter((y) => y.id !== x.id); setSaved(latest.current); if (x.id === chatId) setChatId(newId()); }, t.c.delete, t.c.cancel)}>
            <Ionicons name="trash-outline" size={14} color={c.muted} />
          </Pressable>
        </Row>
      ))}
    </View>
  );
  const tool = (icon: React.ComponentProps<typeof Ionicons>['name'], label: string, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label} style={{ padding: 5 }}><Ionicons name={icon} size={16} color={c.muted} /></Pressable>
  );
  const Steps = ({ steps }: { steps: Step[] }) => (
    <View style={{ gap: 3 }}>{steps.slice(-6).map((x, k) => <Txt key={k} v="small" numberOfLines={1}>{`${({ WebSearch: '🌐', mail_list: '✉️', mail_read: '✉️', calendar: '📅', projects_live: '📡' } as Record<string, string>)[x.name] ?? '📄'} ${toolLabel(x)}`}</Txt>)}</View>
  );
  const running = live?.id === chatId ? live : null;

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.bg, direction: dir }}>
      {desk ? <ScrollView style={{ width: 250, flexGrow: 0, borderEndWidth: 1, borderColor: c.border }} contentContainerStyle={{ padding: 10 }}>{list}</ScrollView> : null}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90} style={{ flex: 1 }}>
        <PomodoroBar />
        {!desk ? (
          <Row style={{ paddingHorizontal: 12, paddingVertical: 6 }}>
            {tool('menu-outline', w.chats, () => setDrawer(true))}
            <Txt numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>{view === 'memory' ? w.memory : chat?.title || w.newChat}</Txt>
            {tool('create-outline', w.newChat, () => go(newId()))}
          </Row>
        ) : null}
        {view === 'memory' ? <AssistantMemory /> : (
          <>
            <ScrollView ref={scroller} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 18, maxWidth: 820, width: '100%', alignSelf: 'center', flexGrow: 1 }} keyboardShouldPersistTaps="handled">
              {!messages.length ? (
                <View style={{ flex: 1, justifyContent: 'center', gap: 14, paddingVertical: 30 }}>
                  <Txt v="h" center>{w.hello}</Txt>
                  <Txt v="muted" center>{route && route.via !== 'local' ? w.offline : w.helloSub}</Txt>
                  <View style={{ alignItems: 'center' }}><Chips options={w.quick.map((q) => ({ value: q, label: q }))} value={null} onChange={(q) => ask(q)} /></View>
                </View>
              ) : null}
              {messages.map((m, i) => m.role === 'user' ? (
                <View key={i} style={{ alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: c.soft, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 14 }}><Txt style={{ lineHeight: 25 }}>{m.content}</Txt></View>
              ) : (
                <View key={i} style={{ gap: 8 }}>
                  {m.steps?.length ? <Steps steps={m.steps} /> : null}
                  <Markdown text={m.content} />
                  {m.remembered?.map((x) => <Pressable key={x} onPress={() => setView('memory')} accessibilityRole="button"><Txt v="small" color={c.success}>{`🧠 ${w.saved}: ${x}`}</Txt></Pressable>)}
                  {m.stopped || m.cut ? <Txt v="small" color={c.danger}>{m.cut ? w.cut : w.stopped}</Txt> : null}
                  {m.actions?.length ? (
                    <View style={{ gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.card }}>
                      <Txt v="small" style={{ fontWeight: '600' }}>{t.coach.proposed}</Txt>
                      {m.actions.map((a, k) => a.type === 'email' ? (
                        <EmailCard key={k} mail={a} sent={!!m.applied?.[k]} onSent={(body) => mark(i, k, { ...a, body })} />
                      ) : (
                        <Row key={k} gap={6}>
                          <Txt style={{ flex: 1, fontSize: 13.5 }} color={m.applied?.[k] ? c.success : c.text}>{m.applied?.[k] ? '✓ ' : ''}{describe(a)}</Txt>
                          {!m.applied?.[k] ? <Btn small kind="ghost" title={t.coach.do} onPress={() => apply(i, [k])} /> : null}
                        </Row>
                      ))}
                      {waiting(m) ? <Btn small title={`${t.coach.doAll} (${waiting(m)})`} onPress={() => apply(i, m.actions!.map((_, k) => k))} /> : null}
                    </View>
                  ) : null}
                  <Row gap={4}>
                    {Platform.OS === 'web' ? tool('copy-outline', w.copy, () => copy(m.content)) : null}
                    {tool('volume-medium-outline', w.listen, () => GenerateSpeech(plainText(m.content), lang))}
                    {i === messages.length - 1 && !busy ? tool('refresh-outline', w.again, again) : null}
                    {m.model ? <Txt v="small">{`${modelName(m.model)} · ${viaLabel(m.via ?? 'service')}`}</Txt> : null}
                  </Row>
                </View>
              ))}
              {running ? <View style={{ gap: 8 }}><Steps steps={running.steps} />{running.text ? <Markdown text={running.text} /> : <Txt v="muted">{t.coach.thinking}</Txt>}</View> : busy && !live ? <Txt v="muted">{t.coach.thinking}</Txt> : null}
            </ScrollView>
            <View style={{ maxWidth: 820, width: '100%', alignSelf: 'center', padding: 12, gap: 8 }}>
              <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 18, backgroundColor: c.card, padding: 8, gap: 4 }}>
                <Input placeholder={w.ph} value={text} onChangeText={setText} multiline style={{ minHeight: 48, maxHeight: 180, backgroundColor: 'transparent' }}
                  // Enter sends on a computer, Shift+Enter starts a line; an Enter that ends an input-method word does neither
                  onKeyPress={(e: any) => { if (desk && e.nativeEvent.key === 'Enter' && !e.nativeEvent.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault?.(); ask(text); } }} />
                <Row wrap>
                  <VoiceToText round onText={(v) => v && setText((p) => [p, v].filter(Boolean).join(' '))} />
                  {route?.via === 'local' ? <Chips options={(['low', 'medium', 'high'] as const).map((value) => ({ value, label: w.effort[value] }))} value={effort} onChange={setEffort} /> : null}
                  {route?.via === 'local' ? <Btn small kind="ghost" title={(w.models as Record<string, string>)[model] ?? model} onPress={() => setModel(model === 'sonnet' ? 'opus' : model === 'opus' ? 'haiku' : 'sonnet')} /> : null}
                  <View style={{ flex: 1 }} />
                  {busy && live ? <Btn small kind="danger" title={`■ ${w.stop}`} onPress={() => abort.current?.abort()} /> : <Btn small title={t.c.send} onPress={() => ask(text)} disabled={!text.trim() || busy} loading={busy} />}
                </Row>
              </View>
            </View>
          </>
        )}
      </KeyboardAvoidingView>
      {!desk ? <Sheet visible={drawer} onClose={() => setDrawer(false)} title={w.chats}>{list}</Sheet> : null}
    </View>
  );
}
