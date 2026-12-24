import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useAI } from './taskparts';
import { lastDays, byTask, minutesOn, PRESETS, roundsOf, streak, taskMinutes, phaseMs } from '@/core/pomo';
import { useDesk, useLang, useTheme } from '@/ctx/Lang';
import { SOUND_KEYS, usePomodoro } from '@/ctx/Pomodoro';
import { fmtClock, today } from '@/lib/dates';
import { useEntity } from '@/lib/db';
import { GenerateSpeech, splitTask } from '@/lib/integrations';
import { sortTasks } from '@/lib/logic';
import type { DailyTask } from '@/lib/types';
import { isLockAdmin, lockAvailable } from '@/lib/phonelock';
import { BarChart } from '@/ui/charts';
import { Btn, Card, Chips, Empty, Input, Progress, Row, Screen, Toggle, Txt, notice } from '@/ui/kit';
import { Text } from '@/ui/text';

const BREATH = [{ key: 'inhale', ms: 4000, to: 1 }, { key: 'hold', ms: 4000, to: 1 }, { key: 'exhale', ms: 6000, to: 0.45 }] as const;
const FLAG: Record<string, string> = { urgent: '#e5484d', high: '#f5a524', medium: '#7b68ee', low: '#a0a7b4' };

function Breathing() {
  const c = useTheme();
  const { t } = useLang();
  const scale = useRef(new Animated.Value(0.45)).current;
  const [i, setI] = useState(0);
  useEffect(() => {
    const p = BREATH[i];
    Animated.timing(scale, { toValue: p.to, duration: p.ms, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'web' }).start();
    const id = setTimeout(() => setI((i + 1) % BREATH.length), p.ms);
    return () => clearTimeout(id);
  }, [i, scale]);
  return (
    <Card style={{ alignItems: 'center' }}>
      <Txt v="sub">🌬 {t.pomo.breathe}</Txt>
      <View style={{ width: 130, height: 130, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={{ position: 'absolute', width: 130, height: 130, borderRadius: 65, backgroundColor: c.soft, borderWidth: 2, borderColor: c.success, transform: [{ scale }] }} />
        <Txt v="sub">{t.pomo[BREATH[i].key]}</Txt>
      </View>
      <Txt v="muted" center>{t.pomo.tips.join(' · ')}</Txt>
    </Card>
  );
}

/** The clock as a ring that empties as the phase runs out. */
function TimerRing({ size, progress, color, track, children }: { size: number; progress: number; color: string; track: string; children?: React.ReactNode }) {
  const stroke = Math.max(8, Math.round(size / 22));
  const r = size / 2 - stroke / 2;
  const len = 2 * Math.PI * r;
  const p = Math.min(1, Math.max(0, progress));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${len} ${len}`} strokeDashoffset={len * p} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      {children}
    </View>
  );
}

/** A small round icon button, the way ClickUp lays out a timer's controls. */
function RoundBtn({ icon, label, onPress, big, color, filled, onDark }: { icon: string; label: string; onPress: () => void; big?: boolean; color?: string; filled?: boolean; onDark?: boolean }) {
  const c = useTheme();
  const d = big ? 64 : 44;
  const tint = color ?? c.primary;
  return (
    <View style={{ alignItems: 'center', gap: 4 }}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
        style={({ hovered }: any) => ({ width: d, height: d, borderRadius: d / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: filled ? tint : onDark ? (hovered ? 'rgba(255,255,255,0.12)' : 'transparent') : hovered ? c.soft : c.card, borderWidth: filled ? 0 : 1, borderColor: onDark ? 'rgba(255,255,255,0.2)' : c.border })}>
        <Text style={{ fontSize: big ? 24 : 16, fontWeight: '700', color: filled || onDark ? '#fff' : color ?? c.text }}>{icon}</Text>
      </Pressable>
      <Text style={{ fontSize: 11, color: onDark ? 'rgba(255,255,255,0.6)' : c.muted }}>{label}</Text>
    </View>
  );
}

function Dots({ done, total, color, track }: { done: number; total: number; color: string; track: string }) {
  return (
    <Row gap={6} style={{ justifyContent: 'center' }}>
      {Array.from({ length: Math.min(total, 12) }, (_, i) => (
        <View key={i} style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: i < done ? color : track }} />
      ))}
    </Row>
  );
}

/** A number field that only commits a whole number in range when it loses focus. */
function NumField({ label, value, min, max, onCommit }: { label: string; value: number; min: number; max: number; onCommit: (n: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <View style={{ flex: 1, minWidth: 130 }}>
      <Input label={label} value={v} onChangeText={setV} keyboardType="number-pad"
        onBlur={() => { const n = Math.min(max, Math.max(min, Math.round(Number(v)) || value)); setV(String(n)); if (n !== value) onCommit(n); }} />
    </View>
  );
}

export default function Pomodoro() {
  const c = useTheme();
  const desk = useDesk();
  const { t, lang, dir } = useLang();
  const p = usePomodoro();
  const ai = useAI();
  const tasks = useEntity('DailyTask').items;
  const history = useEntity('PomodoroSession').items;
  const [busy, setBusy] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const st = p.settings;
  const s = p.session;
  const day = today();
  const set = (patch: Partial<typeof st>) => p.setSettings({ ...st, ...patch });

  const pending = sortTasks(tasks.filter((x) => x.date === day && !x.parent_id && !x.completed));
  const picked = pending.find((x) => x.id === pick) ?? null;
  const stepsOf = (x: DailyTask) => tasks.filter((k) => k.parent_id === x.id && !k.completed).map((k) => k.title);
  const begin = (x?: DailyTask | null) => (x ? p.startSession({ taskId: x.id, taskTitle: x.title, subTasks: stepsOf(x) }) : p.startSession({ taskTitle: t.pomo.freeSession }));

  const startWithAI = async (task: DailyTask) => {
    setBusy(task.id);
    const steps = await ai(() => splitTask(task.title, lang));
    setBusy(null);
    if (steps?.length) p.startSession({ taskId: task.id, taskTitle: task.title, subTasks: steps });
  };

  // the numbers beside the clock
  const todayMin = minutesOn(history, day);
  const goal = st.dailyGoalMin;
  const days = useMemo(() => lastDays(history, day, 7), [history, day]);
  const where = useMemo(() => byTask(history, day, 7), [history, day]);
  const run = streak(history, day, goal);
  const todayLogs = history.filter((x) => x.date === day).sort((a, b) => String(b.start_time ?? '').localeCompare(String(a.start_time ?? '')));
  const weekday = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(lang === 'ar' ? 'ar' : 'en', { weekday: 'short' });

  // where the clock stands
  const total = s ? phaseMs(s) : st.focusMin * 60000;
  const left = s ? p.remainingMs : total;
  const tint = !s || s.phase === 'focus' ? c.primary : c.success;
  const rounds = s ? roundsOf(s) : st.rounds;
  const doneRounds = s ? s.sessionsCompleted : 0;
  const isLong = !!s && s.phase === 'break' && (s.curBreakMin ?? s.breakMin) !== s.breakMin;
  const phaseLabel = !s ? t.pomo.focus : s.held ? t.pomo.ready : s.phase === 'focus' ? t.pomo.focus : isLong ? t.pomo.longBreak : t.pomo.shortBreak;
  const presetKey = PRESETS.find((x) => x.focusMin === st.focusMin && x.breakMin === st.breakMin)?.key ?? 'custom';
  const roundNow = Math.min(rounds, doneRounds + (s?.phase === 'break' ? 0 : 1));

  const toggle = () => (!s ? begin(picked) : s.paused ? p.resumeSession() : p.pauseSession());

  // keyboard on the web: space starts or pauses, S skips, F fills the screen, Esc leaves it
  const keyRef = useRef({ toggle, skip: p.skipPhase, s, full });
  keyRef.current = { toggle, skip: p.skipPhase, s, full };
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const k = keyRef.current;
      if (e.code === 'Space') { e.preventDefault(); k.toggle(); }
      else if (e.key === 's' || e.key === 'S' || e.key === 'س') { if (k.s) k.skip(); }
      else if (e.key === 'f' || e.key === 'F' || e.key === 'ب') setFull((v) => !v);
      else if (e.key === 'Escape' && k.full) setFull(false);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const clock = (size: number, onDark = false) => (
    <TimerRing size={size} progress={1 - left / total} color={tint} track={onDark ? 'rgba(255,255,255,0.12)' : c.track}>
      <Text style={{ fontSize: Math.round(size / 16), fontWeight: '600', color: onDark ? 'rgba(255,255,255,0.75)' : tint }}>{phaseLabel}</Text>
      <Text style={{ fontSize: Math.round(size / 4.8), fontWeight: '700', color: onDark ? '#fff' : c.text, fontVariant: ['tabular-nums'], direction: 'ltr' }}>{fmtClock(left)}</Text>
      <Text style={{ fontSize: Math.round(size / 20), color: onDark ? 'rgba(255,255,255,0.6)' : c.muted }}>{t.pomo.round} {roundNow} {t.pomo.of} {rounds}</Text>
    </TimerRing>
  );

  const controls = (onDark = false) => (
    <Row gap={16} style={{ justifyContent: 'center', alignItems: 'flex-start' }} wrap>
      {s ? <RoundBtn onDark={onDark} icon="↺" label={t.pomo.reset} onPress={p.resetSession} /> : null}
      {s ? <RoundBtn onDark={onDark} icon="⏭" label={t.pomo.skip} onPress={p.skipPhase} /> : null}
      <RoundBtn big filled color={tint} icon={!s || s.paused ? '▶' : '❚❚'} label={!s ? t.c.start : s.held ? t.pomo.startRound : s.paused ? t.pomo.resume : t.pomo.pause} onPress={toggle} />
      {s ? <RoundBtn onDark={onDark} icon="+5" label={t.pomo.extend} onPress={() => p.extend(5)} /> : null}
      {s ? <RoundBtn onDark={onDark} icon="■" label={t.pomo.stop} color={c.danger} onPress={p.interruptSession} /> : null}
      {!onDark ? <RoundBtn icon="⛶" label={t.pomo.fullscreen} onPress={() => setFull(true)} /> : null}
    </Row>
  );

  const current = s ? (s.subTasks[s.step] ?? s.taskTitle) : picked?.title ?? t.pomo.freeSession;

  const timerCard = (
    <Card style={{ alignItems: 'center', gap: 14, paddingVertical: 22 }}>
      {!s ? (
        <Chips
          options={[...PRESETS.map((x) => ({ value: x.key, label: `${t.pomo.presets[x.key]} ${x.focusMin}/${x.breakMin}` })), { value: 'custom', label: `⚙️ ${t.pomo.custom}` }]}
          value={presetKey}
          onChange={(k) => {
            const pr = PRESETS.find((x) => x.key === k);
            if (pr) set({ focusMin: pr.focusMin, breakMin: pr.breakMin, longBreakMin: pr.longBreakMin });
            else setShowSettings(true);
          }}
        />
      ) : null}
      {clock(desk ? 280 : 240)}
      <Dots done={doneRounds} total={rounds} color={c.primary} track={c.track} />
      <View style={{ alignItems: 'center', gap: 2 }}>
        <Txt v="muted" center>{t.pomo.current}</Txt>
        <Txt v="sub" center>{current}</Txt>
        {s?.subTasks.length ? <Txt v="small" center>{s.taskTitle} · {t.pomo.step} {s.step + 1}/{s.subTasks.length}</Txt> : null}
      </View>
      {controls()}
      {s ? (
        <Pressable onPress={p.distracted} accessibilityRole="button" style={({ hovered }: any) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: hovered ? c.soft : 'transparent' })}>
          <Text style={{ fontSize: 14 }}>😵‍💫</Text>
          <Text style={{ color: c.muted, fontSize: 13 }}>{t.pomo.distracted} · {s.distractions ?? 0}</Text>
        </Pressable>
      ) : null}
      {Platform.OS === 'web' ? <Txt v="small" center>⌨️ {t.pomo.keys}</Txt> : null}
    </Card>
  );

  const doneCard = p.completedSession ? (
    <Card style={{ borderColor: c.success, borderWidth: 1, alignItems: 'center' }}>
      <Txt v="h">🎉 {t.pomo.done}</Txt>
      <Txt>{p.completedSession.taskTitle}</Txt>
      <Txt v="muted">{p.completedSession.focusMinutes} {t.c.minutes} · {p.completedSession.sessions} {t.pomo.roundsDone} · {p.completedSession.distractions ?? 0} {t.pomo.distractions}</Txt>
      <Btn small kind="ghost" title={t.c.close} onPress={p.clearCompleted} />
    </Card>
  ) : null;

  const align = dir === 'rtl' ? 'right' : 'left';
  const statTile = (label: string, value: string, sub?: string, color?: string) => (
    <View style={{ flex: 1, minWidth: 110, padding: 12, borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, gap: 2 }}>
      <Text style={{ color: c.muted, fontSize: 12, textAlign: align }}>{label}</Text>
      <Text style={{ color: color ?? c.text, fontSize: 22, fontWeight: '700', textAlign: align }}>{value}</Text>
      {sub ? <Text style={{ color: c.muted, fontSize: 11.5, textAlign: align }}>{sub}</Text> : null}
    </View>
  );

  const statsPanel = (
    <View style={{ gap: 12 }}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt v="sub">🎯 {t.pomo.dailyGoal}</Txt>
          <Txt v="muted">{todayMin} / {goal} {t.pomo.minutesShort}</Txt>
        </Row>
        <Progress value={(todayMin / Math.max(1, goal)) * 100} color={todayMin >= goal ? c.success : c.primary} />
        {todayMin >= goal ? <Txt v="small" color={c.success}>{t.pomo.goalMet}</Txt> : null}
      </Card>
      <Row wrap gap={10}>
        {statTile(t.pomo.statsToday, `${todayMin} ${t.pomo.min}`, `${todayLogs.length} ${t.pomo.sessionsToday}`)}
        {statTile(t.pomo.streak, `🔥 ${run}`, undefined, run ? c.warn : undefined)}
        {statTile(t.pomo.statsTotal, `${(history.reduce((n, x) => n + (x.focus_minutes ?? 0), 0) / 60).toFixed(1)} ${t.c.hours}`)}
      </Row>
      <Card>
        <Txt v="sub">📊 {t.pomo.week}</Txt>
        <BarChart data={days.map((d) => ({ label: weekday(d.date), value: d.minutes, color: d.minutes >= goal ? c.success : c.primary }))} height={120} />
      </Card>
      {where.length ? (
        <Card>
          <Txt v="sub">🧭 {t.pomo.where}</Txt>
          {where.map((w) => (
            <View key={w.title} style={{ gap: 4 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt numberOfLines={1} style={{ flex: 1 }}>{w.title}</Txt>
                <Txt v="muted">{w.minutes} {t.pomo.min}</Txt>
              </Row>
              <Progress value={(w.minutes / where[0].minutes) * 100} height={5} />
            </View>
          ))}
        </Card>
      ) : null}
      <Card>
        <Txt v="sub">🕘 {t.pomo.todayLog}</Txt>
        {todayLogs.length ? todayLogs.map((x) => (
          <Row key={x.id} style={{ justifyContent: 'space-between', paddingVertical: 4, borderBottomWidth: 1, borderColor: c.border }}>
            <Txt v="small" style={{ width: 90, direction: 'ltr' }}>{x.start_time ?? ''}–{x.end_time ?? ''}</Txt>
            <Txt numberOfLines={1} style={{ flex: 1 }}>{x.task_title}</Txt>
            <Txt v="muted">{x.focus_minutes ?? 0} {t.pomo.min}{x.distractions ? ` · 😵‍💫${x.distractions}` : ''}</Txt>
          </Row>
        )) : <Txt v="muted">{t.pomo.noLog}</Txt>}
      </Card>
    </View>
  );

  const taskList = !s ? (
    <Card style={{ gap: 0, padding: 0, overflow: 'hidden' }}>
      <Row style={{ justifyContent: 'space-between', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderColor: c.border }}>
        <Txt v="sub">{t.pomo.pickTask}</Txt>
        <Btn small kind="ghost" title={`▶ ${t.pomo.freeSession}`} onPress={() => begin(null)} />
      </Row>
      {pending.length ? pending.map((x) => {
        const on = pick === x.id;
        const spent = taskMinutes(history, x.id, x.title);
        return (
          <Pressable key={x.id} onPress={() => setPick(on ? null : x.id)}
            style={({ hovered }: any) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.border, backgroundColor: on || hovered ? c.soft : 'transparent' })}>
            <View style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: on ? c.primary : c.border, alignItems: 'center', justifyContent: 'center' }}>
              {on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.primary }} /> : null}
            </View>
            <Text style={{ color: FLAG[x.priority ?? 'medium'] ?? c.muted, fontSize: 13 }}>⚑</Text>
            <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: 14, textAlign: align }}>{x.title}</Text>
            {spent ? <Text style={{ color: c.muted, fontSize: 12 }}>⏱ {spent} {t.pomo.min}</Text> : null}
            <Btn small kind="ghost" title="🤖" loading={busy === x.id} onPress={() => startWithAI(x)} />
            <Btn small title={`▶ ${t.c.start}`} onPress={() => begin(x)} />
          </Pressable>
        );
      }) : <View style={{ padding: 14 }}><Empty icon="⏱" text={t.pomo.noTasks} /></View>}
    </Card>
  ) : s.subTasks.length ? (
    <Card>
      {s.subTasks.map((stp, i) => (
        <Row key={i} gap={8}>
          <Text style={{ color: i < s.step ? c.success : i === s.step ? c.primary : c.muted }}>{i < s.step ? '✓' : i === s.step ? '▶' : '○'}</Text>
          <Txt v={i === s.step ? 'body' : 'muted'} style={{ flex: 1, fontWeight: i === s.step ? '700' : '400', textDecorationLine: i < s.step ? 'line-through' : 'none' }}>{stp}</Txt>
        </Row>
      ))}
    </Card>
  ) : null;

  const settingsCard = (
    <Card>
      <Pressable onPress={() => setShowSettings((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt v="sub">⚙️ {t.pomo.settings}</Txt>
        <Txt v="muted">{st.focusMin}/{st.breakMin}/{st.longBreakMin} · {st.rounds}× {showSettings ? '▴' : '▾'}</Txt>
      </Pressable>
      {showSettings ? (
        <View style={{ gap: 10 }}>
          <Row wrap gap={10} style={{ alignItems: 'flex-start' }}>
            <NumField label={`🎯 ${t.pomo.focusMin}`} value={st.focusMin} min={1} max={240} onCommit={(focusMin) => set({ focusMin })} />
            <NumField label={`☕ ${t.pomo.breakMin}`} value={st.breakMin} min={1} max={120} onCommit={(breakMin) => set({ breakMin })} />
            <NumField label={`🛋 ${t.pomo.longBreakMin}`} value={st.longBreakMin} min={1} max={120} onCommit={(longBreakMin) => set({ longBreakMin })} />
          </Row>
          <Row wrap gap={10} style={{ alignItems: 'flex-start' }}>
            <NumField label={`🔁 ${t.pomo.roundsLabel}`} value={st.rounds} min={1} max={12} onCommit={(rounds) => set({ rounds })} />
            <NumField label={t.pomo.longEvery} value={st.longEvery} min={0} max={12} onCommit={(longEvery) => set({ longEvery })} />
            <NumField label={t.pomo.dailyGoalMin} value={st.dailyGoalMin} min={10} max={720} onCommit={(dailyGoalMin) => set({ dailyGoalMin })} />
          </Row>
          <Toggle label={t.pomo.autoFocus} value={st.autoFocus} onChange={(autoFocus) => set({ autoFocus })} />
          {lockAvailable ? <Toggle label={t.lock.withFocus} value={!!st.lockPhone} onChange={(lockPhone) => (lockPhone && !isLockAdmin() ? notice(t.lock.needGrant) : set({ lockPhone }))} /> : null}
        </View>
      ) : null}
      <Txt v="muted">🔊 {t.pomo.sound}</Txt>
      <Chips scroll options={SOUND_KEYS.map((k) => ({ value: k, label: t.sounds[k as keyof typeof t.sounds] }))} value={st.sound} onChange={(sound) => set({ sound })} />
      {st.sound !== 'none' ? (
        <Row>
          <Btn small kind="ghost" title="−" onPress={() => set({ volume: Math.max(0, Math.round((st.volume - 0.1) * 10) / 10) })} />
          <View style={{ flex: 1 }}><Progress value={st.volume * 100} /></View>
          <Btn small kind="ghost" title="+" onPress={() => set({ volume: Math.min(1, Math.round((st.volume + 0.1) * 10) / 10) })} />
          <Txt v="small">{Math.round(st.volume * 100)}%</Txt>
        </Row>
      ) : null}
    </Card>
  );

  const breakExtras = s?.phase === 'break' ? (
    <>
      <Breathing />
      <Btn kind="ghost" title={`🔊 ${t.pomo.voiceGuide}`} onPress={() => GenerateSpeech(t.pomo.tips.join('. '), lang)} />
    </>
  ) : null;

  const main = (
    <View style={{ gap: 12, flex: desk ? 1.5 : undefined, minWidth: desk ? 420 : undefined }}>
      {doneCard}
      {timerCard}
      {breakExtras}
      {taskList}
      {settingsCard}
    </View>
  );

  return (
    <Screen>
      {desk ? (
        <Row gap={20} style={{ alignItems: 'flex-start' }}>
          {main}
          <View style={{ flex: 1, minWidth: 300 }}>{statsPanel}</View>
        </Row>
      ) : (
        <>
          {main}
          {statsPanel}
        </>
      )}

      <Modal visible={full} animationType="fade" onRequestClose={() => setFull(false)}>
        <View style={{ flex: 1, backgroundColor: '#14141a', alignItems: 'center', justifyContent: 'center', gap: 22, padding: 24, direction: dir }}>
          <Pressable onPress={() => setFull(false)} style={{ position: 'absolute', top: 24, end: 24, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' }}>
            <Text style={{ color: '#fff' }}>✕ {t.pomo.exitFull}</Text>
          </Pressable>
          <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 18, textAlign: 'center' }}>{current}</Text>
          {clock(Platform.OS === 'web' ? 380 : 300, true)}
          <Dots done={doneRounds} total={rounds} color={tint} track="rgba(255,255,255,0.15)" />
          {controls(true)}
          {s ? (
            <Pressable onPress={p.distracted} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' }}>
              <Text style={{ color: 'rgba(255,255,255,0.8)' }}>😵‍💫 {t.pomo.distracted} · {s.distractions ?? 0}</Text>
            </Pressable>
          ) : null}
        </View>
      </Modal>
    </Screen>
  );
}
