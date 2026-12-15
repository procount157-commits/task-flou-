import { Ionicons } from '@expo/vector-icons';
import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Modal, Platform, Vibration, View } from 'react-native';

import { PhoneBanner } from './Phone';
import { Awake, PuzzleRun } from './Puzzles';
import { Level, PUZZLE_KINDS, PuzzleKind, alarmRules } from '@/core/puzzles';
import { useLang, useTheme } from '@/ctx/Lang';
import { today } from '@/lib/dates';
import { kv, useEntity, useKV } from '@/lib/db';
import { sortTasks } from '@/lib/logic';
import { scheduleAlarms, silenceAlarm } from '@/lib/notify';
import { nativeAlarmAvailable, pickRingtone, ringingAlarmId, startRinging, stopRinging } from '@/lib/phonelock';
import type { Alarm } from '@/lib/types';
import { Badge, Btn, Card, Chips, Empty, Input, Row, Screen, Sheet, Toggle, Txt, confirm, opts } from '@/ui/kit';
import { Segmented, Tap } from '@/ui/motion';
import { TimeField } from '@/ui/pickers';
import { DaysPicker } from '@/ui/shared';

const SIRENS: Record<Alarm['sound'], number> = {
  dawn: require('../../assets/sounds/alarm_dawn.mp3'),
  piano: require('../../assets/sounds/alarm_piano.mp3'),
  qanun: require('../../assets/sounds/alarm_qanun.mp3'),
  oud: require('../../assets/sounds/alarm_oud.mp3'),
  kalimba: require('../../assets/sounds/alarm_kalimba.mp3'),
  spring: require('../../assets/sounds/alarm_spring.mp3'),
  bells: require('../../assets/sounds/alarm_bells.mp3'),
  energy: require('../../assets/sounds/alarm_energy.mp3'),
  ambulance: require('../../assets/sounds/alarm_ambulance.wav'),
  whistle: require('../../assets/sounds/alarm_whistle.wav'),
  wail: require('../../assets/sounds/alarm_wail.wav'),
  police: require('../../assets/sounds/alarm_police.wav'),
  klaxon: require('../../assets/sounds/alarm_klaxon.wav'),
  beeper: require('../../assets/sounds/alarm_beeper.wav'),
  buzzer: require('../../assets/sounds/alarm_buzzer.wav'),
  bell: require('../../assets/sounds/alarm_bell.wav'),
  alert: require('../../assets/sounds/alarm_alert.wav'),
};
const TUNES: Alarm['sound'][] = ['dawn', 'piano', 'qanun', 'oud', 'kalimba', 'spring', 'bells', 'energy'];
const HARSH: Alarm['sound'][] = ['ambulance', 'police', 'wail', 'alert', 'klaxon', 'beeper', 'buzzer', 'bell', 'whistle'];
const NONE: Alarm[] = [];

// The ringing screen: the siren goes on and the back button is dead until the puzzles are solved.
function Ringing({ alarm, all, onStop }: { alarm: Alarm; all: Alarm[]; onStop: (seconds: number) => void }) {
  const player = useRef<AudioPlayer | null>(null);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => true);
    // On the phone the Android service does the ringing, so it survives the screen locking;
    // it is started here only if it is not already ringing (the test button, or a late open).
    if (nativeAlarmAvailable) {
      if (!ringingAlarmId()) startRinging(alarm, all);
      return () => back.remove();
    }
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    if (!alarm.vibrateOnly)
      try {
        const p = createAudioPlayer(SIRENS[alarm.sound]);
        p.loop = true;
        p.volume = (alarm.volume ?? 100) / 100;
        p.play();
        player.current = p;
      } catch {}
    if (Platform.OS !== 'web' && (alarm.vibe !== 'off' || alarm.vibrateOnly)) Vibration.vibrate(alarm.vibe === 'soft' ? [0, 400, 900] : [0, 700, 300], true);
    return () => {
      back.remove();
      Vibration.cancel();
      try {
        player.current?.pause();
        player.current?.remove();
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarm.id]);
  return <PuzzleRun rules={alarmRules(alarm)} heading={`${alarm.time}${alarm.label ? ` · ${alarm.label}` : ''}`} onDone={onStop} />;
}

const FRESH: Omit<Alarm, 'id'> = { time: '06:00', days: [], sound: 'dawn', vibe: 'max', challenge: 'both', puzzles: PUZZLE_KINDS, rounds: 2, level: 2, enabled: true };

function Editor({ initial, onClose, onSave, onListen }: { initial: Partial<Alarm> | null; onClose: () => void; onSave: (a: Omit<Alarm, 'id'>) => void; onListen: (s: Alarm['sound'], volume?: number) => void }) {
  const c = useTheme();
  const { t } = useLang();
  const [a, setA] = useState<Omit<Alarm, 'id'>>(FRESH);
  useEffect(() => {
    if (initial) setA({ ...FRESH, ...initial, puzzles: initial.id ? alarmRules(initial as Alarm).kinds : PUZZLE_KINDS });
  }, [initial]);
  const set = (p: Partial<Alarm>) => setA((x) => ({ ...x, ...p }));
  const kinds = a.puzzles ?? [];
  const puzzles = a.challenge === 'puzzles' || a.challenge === 'both';
  const flip = (k: PuzzleKind) => set({ puzzles: kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k] });
  return (
    <Sheet visible={!!initial} onClose={onClose} title={initial?.id ? t.c.edit : t.alarm.add} footer={<Btn title={t.c.save} disabled={puzzles && !kinds.length} onPress={() => { onSave({ ...a, puzzles: puzzles ? kinds : undefined }); onClose(); }} />}>
      <TimeField label={t.c.time} value={a.time} allowClear={false} onChange={(time) => time && set({ time })} />
      <Txt v="muted">{t.today.repeat}</Txt>
      <DaysPicker value={a.days} onChange={(days) => set({ days })} />
      <Txt v="muted">{t.alarm.challenge}</Txt>
      <Chips options={opts(t.alarm.ch)} value={a.challenge} onChange={(challenge) => set({ challenge })} />
      {puzzles ? (
        <>
          <Txt v="muted">{t.puzzle.which}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {PUZZLE_KINDS.map((k) => {
              const on = kinds.includes(k);
              return (
                <Tap key={k} onPress={() => flip(k)} feel="tick" give={0.95} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  style={{ width: '48%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 14, backgroundColor: on ? c.soft : c.card, borderWidth: 1.5, borderColor: on ? c.primary : c.border }}>
                  <Ionicons name={PUZZLE_ICONS[k]} size={20} color={on ? c.primary : c.muted} />
                  <Txt style={{ flex: 1 }} color={on ? c.text : c.muted}>{t.puzzle.kinds[k]}</Txt>
                </Tap>
              );
            })}
          </View>
          {!kinds.length ? <Txt v="small" color={c.danger}>{t.puzzle.atLeast}</Txt> : null}
        </>
      ) : null}
      {a.challenge !== 'steps' ? (
        <>
          <Txt v="muted">{t.puzzle.rounds}</Txt>
          <Segmented options={['1', '2', '3', '4', '5', '6'].map((x) => ({ value: x, label: x }))} value={String(a.rounds ?? 3)} onChange={(x) => set({ rounds: Number(x) })} />
          <Txt v="muted">{t.puzzle.level}</Txt>
          <Segmented options={(['1', '2', '3'] as const).map((x) => ({ value: x, label: t.puzzle.levels[x] }))} value={String(a.level ?? 2) as '1'} onChange={(x) => set({ level: Number(x) as Level })} />
        </>
      ) : null}
      <Txt v="muted">{t.alarm.mode}</Txt>
      <Segmented options={(['sound', 'vibrate'] as const).map((v) => ({ value: v, label: t.alarm.modes[v] }))} value={a.vibrateOnly ? 'vibrate' : 'sound'}
        onChange={(m) => set(m === 'vibrate' ? { vibrateOnly: true, vibe: a.vibe === 'off' ? 'max' : a.vibe } : { vibrateOnly: false })} />
      {!a.vibrateOnly ? (
        <>
          <Txt v="muted">{t.alarm.volume} · {a.volume ?? 100}%</Txt>
          <VolumeBar value={a.volume ?? 100} onChange={(volume) => set({ volume })} onRelease={(volume) => onListen(a.sound, volume)} />
          <Txt v="small">{t.alarm.volumeHint}</Txt>
        </>
      ) : null}
      {a.vibrateOnly ? null : [{ title: t.alarm.tunes, list: TUNES }, { title: t.alarm.harsh, list: HARSH }].map((g) => (
        <View key={g.title} style={{ gap: 8 }}>
          <Txt v="muted">{g.title}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {g.list.map((sound) => {
              const on = !a.tone && a.sound === sound;
              return (
                <Tap key={sound} onPress={() => { set({ sound, tone: undefined }); onListen(sound, a.volume); }} feel="tick" give={0.95} accessibilityRole="radio" accessibilityState={{ selected: on }}
                  style={{ width: '48%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 14, backgroundColor: on ? c.primary : c.card, borderWidth: 1.5, borderColor: on ? c.primary : c.border }}>
                  <Ionicons name={on ? 'volume-high' : 'play'} size={17} color={on ? c.onPrimary : c.muted} />
                  <Txt style={{ flex: 1 }} color={on ? c.onPrimary : c.text}>{t.alarm.sounds[sound]}</Txt>
                </Tap>
              );
            })}
          </View>
        </View>
      ))}
      <Txt v="muted">{t.alarm.vibe}</Txt>
      <Segmented options={(a.vibrateOnly ? (['max', 'soft'] as const) : (['max', 'soft', 'off'] as const)).map((v) => ({ value: v, label: t.alarm.vibes[v] }))} value={a.vibe ?? 'max'} onChange={(vibe) => set({ vibe })} />
      {!a.vibrateOnly ? <Toggle label={t.alarm.rise} value={!!a.rise} onChange={(rise) => set({ rise })} /> : null}
      <Toggle label={t.alarm.say} value={!!a.say} onChange={(say) => set({ say })} />
      <Input label={t.alarm.label} value={a.label ?? ''} onChangeText={(label) => set({ label })} suggestions={t.alarm.labels} />
    </Sheet>
  );
}

// Ten steps from 10% to 100%: tap or drag along the bar. Plays the chosen sound at that level on release.
function VolumeBar({ value, onChange, onRelease }: { value: number; onChange: (v: number) => void; onRelease: (v: number) => void }) {
  const c = useTheme();
  const steps = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 44 }} accessibilityRole="adjustable" accessibilityValue={{ min: 10, max: 100, now: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => { const v = Math.min(100, Math.max(10, value + (e.nativeEvent.actionName === 'increment' ? 10 : -10))); onChange(v); onRelease(v); }}>
      <Ionicons name="volume-low" size={18} color={c.muted} />
      {steps.map((s, i) => (
        <Tap key={s} feel="tick" give={0.9} onPress={() => { onChange(s); onRelease(s); }} style={{ flex: 1, height: 12 + i * 3.2, borderRadius: 4, backgroundColor: s <= value ? c.primary : c.track }} />
      ))}
      <Ionicons name="volume-high" size={18} color={c.muted} />
    </View>
  );
}

const PUZZLE_ICONS: Record<PuzzleKind, keyof typeof Ionicons.glyphMap> = {
  math: 'calculator-outline', series: 'trending-up-outline', memory: 'grid-outline', simon: 'color-palette-outline', order: 'list-outline', slide: 'extension-puzzle-outline', word: 'text-outline', odd: 'eye-outline',
};

export default function AlarmScreen() {
  const c = useTheme();
  const { t } = useLang();
  const router = useRouter();
  const tasks = useEntity('DailyTask').items;
  const [awake, setAwake] = useState<number | null>(null);
  const [practice, setPractice] = useState(false);
  const params = useLocalSearchParams<{ ring?: string }>();
  const [alarms, setAlarms] = useKV<Alarm[]>('alarms', NONE);
  const [form, setForm] = useState<Partial<Alarm> | null>(null);
  const [testing, setTesting] = useState<Alarm | null>(null);
  const preview = useRef<AudioPlayer | null>(null);
  // an alarm the service is already ringing wins, so opening the app any other way still lands on it
  const [nativeRing, setNativeRing] = useState('');
  useEffect(() => {
    const read = () => setNativeRing(ringingAlarmId());
    read();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && read());
    return () => sub.remove();
  }, [params.ring]);
  const ringing = useMemo(() => testing ?? alarms.find((a) => a.id === (params.ring || nativeRing)) ?? null, [testing, alarms, params.ring, nativeRing]);

  const save = async (next: Alarm[]) => {
    await setAlarms(next);
    if (await scheduleAlarms(next, t.alarm.ringing)) await kv.set('sched:alarms', JSON.stringify([today(), next]));
  };
  const stop = async (seconds: number) => {
    const id = ringing?.id;
    stopRinging();
    setNativeRing('');
    setTesting(null);
    router.setParams({ ring: '' });
    if (id) await silenceAlarm(id);
    setAwake(seconds);
  };
  const listen = (sound: Alarm['sound'], volume = 60) => {
    try {
      preview.current?.remove();
      const p = createAudioPlayer(SIRENS[sound]);
      p.volume = volume / 100;
      p.play();
      preview.current = p;
      // a tune needs a few bars before it can be judged; a siren does not
      setTimeout(() => p === preview.current && (p.remove(), (preview.current = null)), TUNES.includes(sound) ? 10000 : 3000);
    } catch {}
  };

  // a full-screen modal, so neither the tab bar nor the back button offers a way out
  if (ringing)
    return (
      <Modal visible animationType="none" onRequestClose={() => {}} statusBarTranslucent>
        <Ringing alarm={ringing} all={alarms} onStop={stop} />
      </Modal>
    );

  if (awake !== null) {
    const first = sortTasks(tasks.filter((x) => x.date === today() && !x.completed && !x.parent_id))[0];
    const leave = (path?: string) => { setAwake(null); if (path) router.navigate(path as any); };
    return (
      <Modal visible animationType="fade" onRequestClose={() => leave()} statusBarTranslucent>
        <Awake seconds={awake} task={first} onDay={() => leave('/day')} onWrite={() => leave('/journal?write=1')} onClose={() => leave()} />
      </Modal>
    );
  }
  if (practice)
    return (
      <Modal visible animationType="fade" onRequestClose={() => setPractice(false)} statusBarTranslucent>
        <PuzzleRun rules={{ walk: false, kinds: PUZZLE_KINDS, rounds: 8, level: 2 }} onDone={() => setPractice(false)} onQuit={() => setPractice(false)} />
      </Modal>
    );

  return (
    <Screen>
      <PhoneBanner />
      <Btn title={`+ ${t.alarm.add}`} onPress={() => setForm({})} />
      <Card onPress={() => setPractice(true)}>
        <Row gap={12}>
          <Ionicons name="extension-puzzle" size={26} color={c.primary} />
          <View style={{ flex: 1 }}>
            <Txt style={{ fontWeight: '600' }}>{t.puzzle.practise}</Txt>
            <Txt v="small">{t.puzzle.practiseHint}</Txt>
          </View>
        </Row>
      </Card>
      <Txt v="small">{nativeAlarmAvailable ? t.alarm.lockNote : t.alarm.note}</Txt>
      {!alarms.length ? <Empty icon="⏰" text={t.alarm.empty} /> : [...alarms].sort((a, b) => a.time.localeCompare(b.time)).map((a) => (
        <Card key={a.id}>
          <Toggle label={`${a.time}${a.label ? ` · ${a.label}` : ''}`} value={a.enabled} onChange={(enabled) => save(alarms.map((x) => (x.id === a.id ? { ...x, enabled } : x)))} />
          <Row wrap gap={4}>
            {a.vibrateOnly ? <Badge text={`📳 ${t.alarm.vibrateOnly}`} color={c.primary} /> : <Badge text={a.tone ? `🎵 ${a.tone.title || t.alarm.deviceTone}` : t.alarm.sounds[a.sound]} />}
            {!a.vibrateOnly && (a.volume ?? 100) < 100 ? <Badge text={`🔊 ${a.volume}%`} /> : null}
            <Badge text={t.alarm.ch[a.challenge]} color={c.primary} />
            {a.challenge !== 'steps' ? <Badge text={`${alarmRules(a).rounds} · ${t.puzzle.levels[String(alarmRules(a).level) as '1']}`} /> : null}
            <Badge text={a.days.length && a.days.length < 7 ? [...a.days].sort().map((d) => t.daysShort[d]).join(' ') : t.alarm.everyDay} />
          </Row>
          <Row wrap gap={4}>
            {!a.tone && !a.vibrateOnly ? <Btn small kind="ghost" title={`🔊 ${t.alarm.preview}`} onPress={() => listen(a.sound, a.volume)} /> : null}
            {nativeAlarmAvailable ? <Btn small kind="ghost" title={t.alarm.deviceTone} onPress={async () => { const tone = await pickRingtone(a.tone?.uri); if (tone) save(alarms.map((x) => (x.id === a.id ? { ...x, tone } : x))); }} /> : null}
            {a.tone ? <Btn small kind="ghost" title={t.alarm.builtIn} onPress={() => save(alarms.map((x) => (x.id === a.id ? { ...x, tone: undefined } : x)))} /> : null}
            <Btn small kind="ghost" title={`▶ ${t.alarm.test}`} onPress={() => setTesting(a)} />
            <Btn small kind="ghost" title={t.c.edit} onPress={() => setForm(a)} />
            <Btn small kind="ghost" title={t.c.delete} onPress={() => confirm(t.c.confirmDelete, () => save(alarms.filter((x) => x.id !== a.id)), t.c.delete, t.c.cancel)} />
          </Row>
        </Card>
      ))}
      <Editor initial={form} onClose={() => { setForm(null); preview.current?.remove(); preview.current = null; }} onListen={listen}
        onSave={(v) => save(form?.id ? alarms.map((x) => (x.id === form.id ? { ...x, ...v } : x)) : [...alarms, { ...v, id: Date.now().toString(36), enabled: true }])} />
    </Screen>
  );
}
