import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer } from 'expo-audio';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useAI } from './taskparts';
import { MOOD_COLORS, MoodKey, Thought, excerpt, isWritten, memories, monthStats, promptOf, searchEntries, streak } from '@/core/journal';
import { useLang, useTheme } from '@/ctx/Lang';
import { addDays, fmtDate, pad, parse, today, weekday } from '@/lib/dates';
import { useEntity, useKV } from '@/lib/db';
import { pickImage } from '@/lib/integrations';
import { addThought, putThought, readMonth, removeThought, updateDay, writeStory } from '@/lib/journal';
import { JOURNAL_PROMPTS } from '@/lib/museBank';
import type { JournalEntry } from '@/lib/types';
import { Btn, Card, Chips, Empty, Input, PomodoroBar, Row, Sheet, Txt, notice } from '@/ui/kit';
import { MoodFace, MoodRow } from '@/ui/MoodFace';
import { Segmented, Tap } from '@/ui/motion';
import { VoiceToText, useUndo } from '@/ui/shared';
import { Text, useFontFamily } from '@/ui/text';

const align = (dir: string) => (dir === 'rtl' ? 'right' : 'left') as 'right' | 'left';

/** A field that saves itself: what is typed is kept a moment after the typing stops, and when the screen goes. */
function useAutosave(value: string, save: (v: string) => void) {
  const [draft, setDraft] = useState(value);
  const last = useRef(value);
  const latest = useRef({ draft, save });
  latest.current = { draft, save };
  // a change from elsewhere (the AI's story, another device's copy) replaces the text unless it is being edited
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setDraft(value);
    }
  }, [value]);
  useEffect(() => {
    if (draft === last.current) return;
    const id = setTimeout(() => {
      last.current = draft;
      save(draft);
    }, 700);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);
  useEffect(() => () => {
    if (latest.current.draft !== last.current) latest.current.save(latest.current.draft);
  }, []);
  return [draft, setDraft] as const;
}

function AutoInput({ label, value, onSave, suggestions }: { label: string; value: string; onSave: (v: string) => void; suggestions?: string[] }) {
  const [draft, setDraft] = useAutosave(value, onSave);
  return <Input multiline label={label} value={draft} onChangeText={setDraft} suggestions={suggestions} style={{ minHeight: 56 }} />;
}

/** The writing box. Text, voice or a photo become a thought with the minute it was written. */
function Composer({ day, question, onDone, focusNow, speakNow, accent }: { day: string; question?: string; onDone?: () => void; focusNow?: boolean; speakNow?: boolean; accent?: string }) {
  const c = useTheme();
  const { t, dir } = useLang();
  const undo = useUndo();
  const font = useFontFamily();
  const [text, setText] = useState('');
  const field = useRef<TextInput>(null);
  useEffect(() => {
    if (!focusNow) return;
    const id = setTimeout(() => field.current?.focus(), 350);
    return () => clearTimeout(id);
  }, [focusNow]);
  const add = async (th: { text: string; audio?: string; photo?: string }) => {
    if (!th.text.trim() && !th.audio && !th.photo) return;
    setText('');
    const id = await addThought(day, { ...th, text: th.text.trim(), q: question, source: question ? 'prompt' : 'free', ...(day !== today() ? { time: '12:00' } : {}) });
    undo(t.muse.saved, () => removeThought(day, id));
    onDone?.();
  };
  return (
    <View style={{ backgroundColor: c.card, borderRadius: 20, borderWidth: 1.5, borderColor: text ? accent ?? c.primary : c.border, padding: 8, gap: 4, direction: dir }}>
      <TextInput ref={field} value={text} onChangeText={setText} multiline placeholder={question ? t.diary.answerPh : t.diary.writePh} placeholderTextColor={c.muted} selectionColor={c.primary} cursorColor={c.primary}
        style={{ minHeight: 64, maxHeight: 220, color: c.text, fontSize: 17, lineHeight: 28, paddingHorizontal: 10, paddingTop: 8, textAlign: align(dir), writingDirection: dir, textAlignVertical: 'top', fontFamily: font }} />
      <Row style={{ justifyContent: 'space-between' }}>
        <Tap onPress={async () => { const photo = await pickImage(); if (photo) add({ text, photo }); }} give={0.88} accessibilityRole="button" accessibilityLabel={t.diary.photo} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="image-outline" size={23} color={c.muted} />
        </Tap>
        <Row gap={8}>
          <VoiceToText round autoStart={speakNow} onText={(v, audio) => add({ text: [text, v].filter(Boolean).join(' '), audio })} />
          {text.trim() ? (
            <Tap onPress={() => add({ text })} feel="tap" give={0.94} accessibilityRole="button" style={{ height: 42, paddingHorizontal: 20, borderRadius: 21, backgroundColor: c.text, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: c.bg, fontSize: 15, fontWeight: '700' }}>{t.diary.add}</Text>
            </Tap>
          ) : null}
        </Row>
      </Row>
    </View>
  );
}

function Play({ uri }: { uri: string }) {
  const c = useTheme();
  const { t } = useLang();
  const player = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  const [on, setOn] = useState(false);
  const stop = () => {
    try { player.current?.remove(); } catch {}
    player.current = null;
  };
  useEffect(() => stop, []);
  const press = () => {
    if (on) {
      stop();
      return setOn(false);
    }
    try {
      const p = createAudioPlayer({ uri });
      player.current = p;
      p.addListener('playbackStatusUpdate', (s) => {
        if (!s.didJustFinish) return;
        stop();
        setOn(false);
      });
      p.play();
      setOn(true);
    } catch (e) {
      notice(String(e), t.c.error);
    }
  };
  return (
    <Tap onPress={press} feel="tap" accessibilityRole="button" style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.soft, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 }}>
      <Ionicons name={on ? 'stop' : 'play'} size={15} color={c.primary} />
      <Text style={{ color: c.primary, fontSize: 13 }}>{t.c.listen}</Text>
    </Tap>
  );
}

/** The day's thoughts down a line, each beside its minute, as they were lived. */
function ThoughtLine({ thoughts, onOpen }: { thoughts: Thought[]; onOpen: (x: Thought) => void }) {
  const c = useTheme();
  const { dir } = useLang();
  return (
    <View>
      {thoughts.map((x, i) => (
        <Animated.View key={x.id} entering={FadeInDown.duration(260)}>
          <Tap onPress={() => onOpen(x)} give={0.99} accessibilityRole="button" style={{ flexDirection: 'row', gap: 12, direction: dir }}>
            <Text style={{ width: 42, color: c.muted, fontSize: 12, paddingTop: 5, writingDirection: 'ltr' }}>{x.time}</Text>
            <View style={{ alignItems: 'center', width: 10 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 10, backgroundColor: x.source === 'hour' ? c.warn : c.primary }} />
              {i < thoughts.length - 1 ? <View style={{ flex: 1, width: 1.5, backgroundColor: c.border, marginTop: 4 }} /> : null}
            </View>
            <View style={{ flex: 1, paddingBottom: 20, gap: 8 }}>
              {x.q ? <Txt v="muted">{x.q}</Txt> : null}
              {x.text ? <Text style={{ color: c.text, fontSize: 16, lineHeight: 28, textAlign: align(dir), writingDirection: dir }}>{x.text}</Text> : null}
              {x.photo ? <Image source={{ uri: x.photo }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 16, backgroundColor: c.track }} contentFit="cover" transition={200} /> : null}
              {x.audio ? <Play uri={x.audio} /> : null}
            </View>
          </Tap>
        </Animated.View>
      ))}
    </View>
  );
}

function EditThought({ day, thought, onClose }: { day: string; thought: Thought | null; onClose: () => void }) {
  const c = useTheme();
  const { t } = useLang();
  const undo = useUndo();
  const [text, setText] = useState('');
  useEffect(() => {
    if (thought) setText(thought.text);
  }, [thought]);
  return (
    <Sheet visible={!!thought} onClose={onClose} title={t.diary.edit}
      footer={<Btn title={t.c.save} onPress={() => { if (thought) putThought(day, { ...thought, text: text.trim() }); onClose(); }} />}>
      {thought?.q ? <Txt v="muted">{thought.q}</Txt> : null}
      <Input multiline value={text} onChangeText={setText} style={{ minHeight: 150, fontSize: 16, lineHeight: 27 }} />
      <Tap accessibilityRole="button" style={{ padding: 12, alignItems: 'center' }} onPress={() => {
        if (!thought) return;
        const gone = thought;
        removeThought(day, gone.id);
        onClose();
        undo(t.diary.removed, () => putThought(day, gone));
      }}><Text style={{ color: c.danger, fontSize: 15, fontWeight: '600' }}>{t.c.delete}</Text></Tap>
    </Sheet>
  );
}

const WEEK = 7;
/** Two weeks behind you as a strip: each written day wears its mood's colour. */
function DayStrip({ day, onPick, at }: { day: string; onPick: (d: string) => void; at: Map<string, JournalEntry> }) {
  const c = useTheme();
  const { t, dir } = useLang();
  const now = today();
  // the strip ends today unless an older day is being read; then it centres on that one
  const end = day < addDays(now, -(WEEK - 1)) ? addDays(day, 3) : now;
  const days = Array.from({ length: WEEK }, (_, i) => addDays(end, i - WEEK + 1));
  return (
    <View style={{ flexDirection: 'row', direction: dir }}>
      {days.map((d) => {
        const e = at.get(d);
        const on = d === day;
        const tint = e?.mood ? MOOD_COLORS[e.mood] : isWritten(e) ? c.primary : null;
        return (
          <Tap key={d} disabled={d > now} onPress={() => onPick(d)} feel="tick" give={0.9} accessibilityRole="button" accessibilityLabel={d} accessibilityState={{ selected: on }} style={{ flex: 1, alignItems: 'center', gap: 5 }}>
            <Text style={{ fontSize: 11, color: on ? c.text : c.muted }}>{t.daysShort[weekday(d)]}</Text>
            <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: tint ?? c.card, borderWidth: on ? 2.5 : 1, borderColor: on ? c.text : tint ?? c.border, opacity: d > now ? 0.35 : 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: tint ? '#fff' : c.text }}>{Number(d.slice(8))}</Text>
            </View>
          </Tap>
        );
      })}
    </View>
  );
}

function DayPage({ day, setDay, entry, entries, write, speak }: { day: string; setDay: (d: string) => void; entry?: JournalEntry; entries: JournalEntry[]; write: boolean; speak: boolean }) {
  const c = useTheme();
  const { t, lang, dir } = useLang();
  const ai = useAI();
  const now = today();
  const at = useMemo(() => new Map(entries.map((e) => [e.date, e])), [entries]);
  const run = useMemo(() => streak(entries, now), [entries, now]);
  const past = useMemo(() => (day === now ? memories(entries, now) : []), [entries, day, now]);
  const [turn, setTurn] = useState(0);
  const [answering, setAnswering] = useState(false);
  const [editing, setEditing] = useState<Thought | null>(null);
  const [more, setMore] = useState(false);
  const [telling, setTelling] = useState(false);
  const question = promptOf(JOURNAL_PROMPTS[lang], day, turn);
  const save = (patch: Partial<JournalEntry>) => updateDay(day, patch);
  const thoughts = entry?.thoughts ?? [];
  const tell = async () => {
    if (!isWritten(entry)) return notice(t.diary.storyNeed);
    setTelling(true);
    const story = await ai(() => writeStory(day, lang));
    setTelling(false);
    if (story) save({ story });
  };
  const right = align(dir);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 22, paddingBottom: 110 }} keyboardShouldPersistTaps="handled">
      <View style={{ gap: 14 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ flex: 1, color: c.text, fontSize: 24, fontWeight: '700', textAlign: right }}>{fmtDate(day, lang, t.c, true)}</Text>
          {run ? (
            <Row gap={5}>
              <Ionicons name="flame" size={18} color={c.warn} />
              <Txt v="muted">{run === 1 ? t.diary.streakOne : t.diary.streak(run)}</Txt>
            </Row>
          ) : null}
        </Row>
        <DayStrip day={day} onPick={setDay} at={at} />
      </View>

      <View style={{ gap: 10 }}>
        <Txt v="sub">{t.diary.mood}</Txt>
        <MoodRow value={entry?.mood} onChange={(mood) => save({ mood })} />
      </View>

      <Composer key={`c-${day}-${write}-${speak}`} day={day} focusNow={write} speakNow={speak} />

      <View style={{ gap: 10 }}>
        <Row>
          <Text style={{ flex: 1, color: c.text, fontSize: 18, lineHeight: 30, fontWeight: '600', textAlign: right, writingDirection: dir }}>{question}</Text>
          <Tap onPress={() => setTurn((n) => n + 1)} feel="tick" give={0.85} hitSlop={10} accessibilityRole="button" accessibilityLabel={t.diary.another}><Ionicons name="refresh" size={20} color={c.muted} /></Tap>
        </Row>
        {answering ? <Composer day={day} question={question} focusNow onDone={() => setAnswering(false)} /> : <Btn kind="ghost" title={t.diary.answer} onPress={() => setAnswering(true)} />}
      </View>

      {thoughts.length ? <ThoughtLine thoughts={thoughts} onOpen={setEditing} /> : !isWritten(entry) ? <Txt v="muted" center>{day === now ? t.diary.emptyDay : t.diary.emptyPast}</Txt> : null}

      {entry?.content ? <AutoInput key={`free-${day}`} label={t.diary.free} value={entry.content} onSave={(content) => save({ content })} /> : null}
      {(entry?.audio_urls ?? []).map((u) => <Play key={u} uri={u} />)}

      <View style={{ gap: 10 }}>
        <Txt v="sub">{t.diary.story}</Txt>
        {entry?.story ? <AutoInput key={`story-${day}`} label="" value={entry.story} onSave={(story) => save({ story })} /> : <Txt v="muted">{t.diary.storyHint}</Txt>}
        <Btn kind={entry?.story ? 'ghost' : 'primary'} loading={telling} title={entry?.story ? t.diary.again : t.diary.makeStory} onPress={tell} />
      </View>

      <View style={{ gap: 12 }}>
        <Tap onPress={() => setMore((v) => !v)} give={0.99} accessibilityRole="button" accessibilityState={{ expanded: more }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, direction: dir }}>
          <View style={{ flex: 1 }}>
            <Txt v="sub">{t.diary.more}</Txt>
            <Txt v="muted">{t.diary.moreHint}</Txt>
          </View>
          <Ionicons name={more ? 'chevron-up' : 'chevron-down'} size={20} color={c.muted} />
        </Tap>
        {more ? (
          <View key={day} style={{ gap: 14 }}>
            <Txt v="muted">{t.journal.energy}</Txt>
            <Chips options={t.energy.map((label, i) => ({ value: String(i + 1), label }))} value={entry?.energy ? String(entry.energy) : null} onChange={(v) => save({ energy: Number(v) })} />
            <AutoInput label={t.journal.wins} value={entry?.wins ?? ''} onSave={(wins) => save({ wins })} suggestions={t.sug.wins} />
            <AutoInput label={t.journal.gratitude} value={entry?.gratitude ?? ''} onSave={(gratitude) => save({ gratitude })} suggestions={t.sug.gratitude} />
            <AutoInput label={t.journal.improve} value={entry?.improvements ?? ''} onSave={(improvements) => save({ improvements })} suggestions={t.sug.improve} />
            <AutoInput label={t.journal.tomorrow} value={entry?.tomorrow_focus ?? ''} onSave={(tomorrow_focus) => save({ tomorrow_focus })} suggestions={t.sug.tomorrow} />
          </View>
        ) : null}
      </View>

      {past.length ? (
        <View style={{ gap: 10 }}>
          <Txt v="sub">{t.diary.memories}</Txt>
          {past.map((m) => (
            <Card key={m.entry.date} onPress={() => setDay(m.entry.date)}>
              <Row gap={12}>
                {m.entry.mood ? <MoodFace mood={m.entry.mood} size={34} /> : <Ionicons name="time-outline" size={26} color={c.muted} />}
                <View style={{ flex: 1 }}>
                  <Txt v="muted">{m.kind === 'year' ? t.diary.ago.year(m.years) : t.diary.ago[m.kind]}</Txt>
                  <Txt numberOfLines={2}>{excerpt(m.entry) || t.mood[m.entry.mood ?? 'okay']}</Txt>
                </View>
              </Row>
            </Card>
          ))}
        </View>
      ) : null}
      <EditThought day={day} thought={editing} onClose={() => setEditing(null)} />
    </ScrollView>
  );
}

/** A month as a field of moods, what it adds up to, and what the AI reads in it. */
function MonthPage({ entries, onDay }: { entries: JournalEntry[]; onDay: (d: string) => void }) {
  const c = useTheme();
  const { t, lang, dir } = useLang();
  const ai = useAI();
  const now = today();
  const [ym, setYm] = useState(now.slice(0, 7));
  const [readings, setReadings] = useKV<Record<string, string>>('journal:readings', {});
  const [busy, setBusy] = useState(false);
  const first = parse(`${ym}-01`);
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const at = useMemo(() => new Map(entries.map((e) => [e.date, e])), [entries]);
  const stats = useMemo(() => monthStats(entries, ym), [entries, ym]);
  const shift = (n: number) => {
    const d = new Date(first.getFullYear(), first.getMonth() + n, 1);
    setYm(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  };
  const read = async () => {
    if (stats.days < 3) return notice(t.diary.readNeed);
    setBusy(true);
    const out = await ai(() => readMonth(ym, lang));
    setBusy(false);
    if (out) setReadings({ ...readings, [ym]: out });
  };
  const arrow = (n: number, icon: keyof typeof Ionicons.glyphMap, off = false) => (
    <Tap onPress={() => shift(n)} disabled={off} feel="tick" give={0.85} hitSlop={8} accessibilityRole="button" style={{ padding: 8 }}><Ionicons name={icon} size={22} color={off ? c.border : c.text} /></Tap>
  );
  const fact = (value: number, label: string) => (
    <View style={{ flex: 1 }}>
      <Text style={{ fontSize: 24, fontWeight: '700', color: c.text, textAlign: align(dir) }}>{value.toLocaleString('en-US')}</Text>
      <Txt v="muted">{label}</Txt>
    </View>
  );
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 24, paddingBottom: 110 }}>
      <View style={{ gap: 12 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          {arrow(-1, dir === 'rtl' ? 'chevron-forward' : 'chevron-back')}
          <Text style={{ color: c.text, fontSize: 20, fontWeight: '700' }}>{first.toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { month: 'long', year: 'numeric' })}</Text>
          {arrow(1, dir === 'rtl' ? 'chevron-back' : 'chevron-forward', ym >= now.slice(0, 7))}
        </Row>
        <View style={{ flexDirection: 'row', direction: dir }}>{t.daysShort.map((d, i) => <Text key={i} style={{ flex: 1, textAlign: 'center', fontSize: 12, color: c.muted }}>{d}</Text>)}</View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', direction: dir }}>
          {[...Array(first.getDay()).fill(null), ...Array.from({ length: count }, (_, i) => `${ym}-${pad(i + 1)}`)].map((d: string | null, i) => {
            const e = d ? at.get(d) : undefined;
            const tint = e?.mood ? MOOD_COLORS[e.mood] : isWritten(e) ? c.primary : null;
            return (
              <View key={d ?? `x${i}`} style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: 3 }}>
                {d ? (
                  <Tap onPress={() => onDay(d)} disabled={d > now} feel="tick" give={0.88} accessibilityRole="button" accessibilityLabel={d} style={{ flex: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: tint ?? c.card, borderWidth: d === now ? 2 : 0, borderColor: c.text }}>
                    <Text style={{ fontSize: 14, fontWeight: tint ? '700' : '400', color: tint ? '#fff' : d > now ? c.border : c.muted }}>{Number(d.slice(8))}</Text>
                  </Tap>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>
      <Row style={{ alignItems: 'flex-start', direction: dir }}>
        {fact(stats.days, t.diary.days)}
        {fact(stats.thoughts, t.diary.thoughts)}
        {fact(stats.words, t.diary.words)}
        {stats.mood ? <View style={{ alignItems: 'center', gap: 4 }}><MoodFace mood={stats.mood} size={36} /><Txt v="small">{t.diary.mostly}</Txt></View> : null}
      </Row>
      {readings[ym] ? <Text style={{ color: c.text, fontSize: 16, lineHeight: 29, textAlign: align(dir), writingDirection: dir }}>{readings[ym]}</Text> : null}
      <Btn kind={readings[ym] ? 'ghost' : 'primary'} loading={busy} title={readings[ym] ? t.diary.again : t.diary.readMonth} onPress={read} />
    </ScrollView>
  );
}

function AllPage({ entries, onDay }: { entries: JournalEntry[]; onDay: (d: string) => void }) {
  const c = useTheme();
  const { t, lang, dir } = useLang();
  const [q, setQ] = useState('');
  const [mood, setMood] = useState<MoodKey | ''>('');
  const hits = useMemo(() => searchEntries(entries, q, mood || null), [entries, q, mood]);
  const item = useCallback(({ item: e }: { item: JournalEntry }) => {
    const photo = e.thoughts?.find((x) => x.photo)?.photo;
    return (
      <Tap onPress={() => onDay(e.date)} give={0.985} accessibilityRole="button" style={{ flexDirection: 'row', gap: 14, paddingVertical: 14, borderBottomWidth: 1, borderColor: c.border, direction: dir, alignItems: 'center' }}>
        {e.mood ? <MoodFace mood={e.mood} size={38} /> : <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.track }} />}
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="muted">{fmtDate(e.date, lang, t.c, true)}</Txt>
          <Txt numberOfLines={2} style={{ fontSize: 15, lineHeight: 25 }}>{excerpt(e) || (e.mood ? t.mood[e.mood] : t.diary.noText)}</Txt>
        </View>
        {photo ? <Image source={{ uri: photo }} style={{ width: 56, height: 56, borderRadius: 12 }} contentFit="cover" /> : null}
      </Tap>
    );
  }, [c, dir, lang, onDay, t]);
  return (
    <FlatList
      data={hits}
      keyExtractor={(e) => e.id}
      renderItem={item}
      contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={12}
      windowSize={7}
      ListHeaderComponent={
        <View style={{ gap: 10, marginBottom: 6 }}>
          <Input placeholder={t.diary.search} value={q} onChangeText={setQ} />
          <Chips scroll options={[{ value: '' as const, label: t.c.all }, ...(['great', 'good', 'okay', 'bad', 'terrible'] as const).map((m) => ({ value: m, label: t.mood[m] }))]} value={mood} onChange={(m) => setMood(m as MoodKey | '')} />
        </View>
      }
      ListEmptyComponent={<Empty icon="📔" text={q || mood ? t.diary.none : t.diary.emptyAll} />}
    />
  );
}

export default function Journal() {
  const c = useTheme();
  const { t, dir } = useLang();
  const router = useRouter();
  const params = useLocalSearchParams<{ write?: string; voice?: string; day?: string }>();
  const { items: entries, loading } = useEntity('JournalEntry');
  const [tab, setTab] = useState<'day' | 'month' | 'all'>('day');
  const [day, setDay] = useState(today());
  // what the hour's card asked for: straight to the keyboard or the microphone, on today's page
  const [intent, setIntent] = useState({ write: !!params.write, speak: !!params.voice });
  useEffect(() => {
    if (!params.write && !params.voice) return;
    setTab('day');
    setDay(today());
    setIntent({ write: !!params.write, speak: !!params.voice });
    router.setParams({ write: '', voice: '' });
  }, [params.write, params.voice, router]);
  useEffect(() => {
    if (!params.day) return;
    open(params.day);
    router.setParams({ day: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.day]);
  const open = useCallback((d: string) => {
    setIntent({ write: false, speak: false });
    setDay(d);
    setTab('day');
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, direction: dir }}>
      <PomodoroBar />
      <View style={{ paddingHorizontal: 16, paddingTop: 12, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        <Segmented options={(['day', 'month', 'all'] as const).map((k) => ({ value: k, label: t.diary.tabs[k] }))} value={tab} onChange={setTab} />
      </View>
      <View style={{ flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
        {loading ? <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} />
          : tab === 'day' ? <DayPage key={day} day={day} setDay={open} entry={entries.find((e) => e.date === day)} entries={entries} write={intent.write} speak={intent.speak} />
          : tab === 'month' ? <MonthPage entries={entries} onDay={open} />
          : <AllPage entries={entries} onDay={open} />}
      </View>
    </View>
  );
}
