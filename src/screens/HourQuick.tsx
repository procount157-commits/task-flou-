import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useLang, useTheme } from '@/ctx/Lang';
import { pad, today } from '@/lib/dates';
import { useEntity } from '@/lib/db';
import { addThought, removeThought } from '@/lib/journal';
import { myMuse } from '@/lib/muse';
import { MuseKind, MuseQuestion, museBank } from '@/lib/museBank';
import { closeHourly, currentMuse, focusAvailable, focusEndsAt, phoneHealth, startFocus, stopFocus } from '@/lib/phonelock';
import { Btn, Card, Progress, Row, Txt } from '@/ui/kit';
import { Tap } from '@/ui/motion';
import { VoiceToText, useUndo } from '@/ui/shared';
import { Text, useFontFamily } from '@/ui/text';

// The same three colours as the card the phone draws, so a kind of question is known at a glance.
export const MUSE_TONE: Record<MuseKind, { base: string; accent: string; icon: keyof typeof Ionicons.glyphMap }> = {
  aware: { base: '#12343b', accent: '#8fe3d5', icon: 'eye-outline' },
  alert: { base: '#6b2410', accent: '#ffc58f', icon: 'flash-outline' },
  drive: { base: '#1e3fae', accent: '#ffe08a', icon: 'flame-outline' },
};

/** This hour's question inside the app. Answering is a wish, not a duty: what is written goes to the journal. */
export function MuseCard({ hour, onSaved }: { hour?: string; onSaved?: () => void }) {
  const { t, lang, dir } = useLang();
  const undo = useUndo();
  const font = useFontFamily();
  const [bank, setBank] = useState<MuseQuestion[]>(() => museBank(lang));
  const [turn, setTurn] = useState(() => new Date().getHours() + new Date().getDate() * 5);
  const [asked, setAsked] = useState(() => currentMuse()?.q);
  const [text, setText] = useState('');
  const field = useRef<TextInput>(null);
  useEffect(() => {
    myMuse(lang).then(setBank);
  }, [lang]);
  useEffect(() => {
    if (hour) field.current?.focus();
  }, [hour]);
  const known = bank.find((x) => x.q === asked);
  const item = known ?? (asked ? { q: asked, kind: 'drive' as const } : bank[turn % bank.length]);
  const tone = MUSE_TONE[item.kind];
  const save = async (value: string, audio?: string) => {
    const clean = value.trim();
    if (!clean && !audio) return;
    const day = today();
    setText('');
    const id = await addThought(day, { time: hour, text: clean, q: item.q, audio, source: 'hour' });
    closeHourly();
    undo(t.muse.saved, () => removeThought(day, id));
    onSaved?.();
  };
  return (
    <View style={{ backgroundColor: tone.base, borderRadius: 24, padding: 20, gap: 14, direction: dir }}>
      <Row gap={8}>
        <Ionicons name={tone.icon} size={18} color={tone.accent} />
        <Text style={{ flex: 1, color: tone.accent, fontSize: 14, fontWeight: '600', textAlign: dir === 'rtl' ? 'right' : 'left' }}>{hour ?? t.muse.now} · {t.muse.kinds[item.kind]}</Text>
        <Tap onPress={() => { setAsked(undefined); setTurn((n) => n + 1); }} feel="tick" give={0.85} hitSlop={10} accessibilityRole="button" accessibilityLabel={t.muse.another}><Ionicons name="refresh" size={21} color="#fff" /></Tap>
      </Row>
      <Animated.View key={item.q} entering={FadeInDown.duration(280)}>
        <Text style={{ color: '#fff', fontSize: 24, lineHeight: 38, fontWeight: '700', textAlign: dir === 'rtl' ? 'right' : 'left', writingDirection: dir }}>{item.q}</Text>
      </Animated.View>
      <View style={{ backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
        <TextInput ref={field} value={text} onChangeText={setText} multiline placeholder={t.muse.card.hint} placeholderTextColor="rgba(255,255,255,0.72)" selectionColor={tone.accent} cursorColor={tone.accent}
          style={{ flex: 1, minHeight: 40, maxHeight: 140, color: '#fff', fontSize: 16, textAlign: dir === 'rtl' ? 'right' : 'left', writingDirection: dir, fontFamily: font, paddingVertical: 8 }} />
        {text.trim() ? (
          <Tap onPress={() => save(text)} feel="tap" give={0.88} accessibilityRole="button" accessibilityLabel={t.muse.card.saveLabel} style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="arrow-up" size={22} color={tone.base} />
          </Tap>
        ) : <VoiceToText round onText={(v, uri) => save(v, uri)} />}
      </View>
    </View>
  );
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${h ? pad(Math.floor((s % 3600) / 60)) : pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};

/** The clock the phone keeps running: time to the next question, or the work timer while one is on. */
export function HourClock({ enabled, onEnable }: { enabled: boolean; onEnable: () => void }) {
  const c = useTheme();
  const { t } = useLang();
  const [now, setNow] = useState(Date.now());
  const [focus, setFocus] = useState(focusEndsAt);
  const [length, setLength] = useState(0);
  const [next, setNext] = useState(() => phoneHealth()?.nextAt ?? 0);
  useEffect(() => {
    const read = () => {
      setFocus(focusEndsAt());
      setNext(phoneHealth()?.nextAt ?? 0);
      setNow(Date.now());
    };
    const id = setInterval(() => setNow(Date.now()), 1000);
    // turned on a moment ago: the booking takes a beat to land
    const late = setTimeout(read, 900);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && read());
    return () => {
      clearInterval(id);
      clearTimeout(late);
      sub.remove();
    };
  }, [enabled]);
  const focusing = focus > now;
  const hour = new Date(now);
  const fallback = new Date(now).setHours(hour.getHours() + 1, 0, 0, 0);
  const at = focusing ? focus : next > now ? next : fallback;
  const span = focusing ? (length || Math.ceil((focus - now) / 60000)) * 60000 : 3600000;
  if (!enabled && !focusing)
    return <Card><Row><Txt style={{ flex: 1 }}>{t.muse.off}</Txt><Btn small title={t.muse.turnOn} onPress={onEnable} /></Row></Card>;
  return (
    <Card style={{ gap: 12 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Txt v="muted">{focusing ? t.muse.focus : t.muse.nextIn}</Txt>
        <Text style={{ fontSize: 30, fontWeight: '700', color: focusing ? c.primary : c.text, fontVariant: ['tabular-nums'], writingDirection: 'ltr' }}>{clock(at - now)}</Text>
      </Row>
      <Progress value={Math.min(100, Math.max(0, 100 - ((at - now) / span) * 100))} height={6} />
      {!focusAvailable ? null : focusing ? (
        <Btn kind="ghost" title={t.muse.stop} onPress={() => { stopFocus(); setFocus(0); }} />
      ) : (
        <Row>
          {[15, 25, 45, 60].map((m) => (
            <Btn key={m} kind="ghost" style={{ flex: 1, paddingHorizontal: 4 }} title={`${m} ${t.muse.card.minutes}`} onPress={() => { startFocus(m); setLength(m); setFocus(Date.now() + m * 60000); }} />
          ))}
        </Row>
      )}
    </Card>
  );
}

/** Today hour by hour, the latest first: what was written or logged, and quiet hours still open to fill. */
export function DayTimeline({ from, to, onFill }: { from: string; to: string; onFill: (hour: string) => void }) {
  const c = useTheme();
  const { t } = useLang();
  const day = today();
  const logs = useEntity('ActivityLog').items.filter((l) => l.date === day);
  const thoughts = useEntity('JournalEntry').items.find((e) => e.date === day)?.thoughts ?? [];
  const first = Number(from.slice(0, 2));
  const last = Math.min(Number(to.slice(0, 2)), new Date().getHours());
  const hours = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => last - i);
  if (!hours.length) return null;
  return (
    <View style={{ gap: 2 }}>
      <Txt v="sub" style={{ marginBottom: 6 }}>{t.muse.hours}</Txt>
      {hours.map((h, i) => {
        const lines = [
          ...thoughts.filter((x) => Number(x.time.slice(0, 2)) === h).map((x) => x.text || t.diary.noText),
          ...logs.filter((l) => Number(l.time.slice(0, 2)) === h).map((l) => (l.dialog ?? []).filter((d) => d.role === 'me').map((d) => d.text).join(' · ') || l.text || t.diary.noText),
        ];
        return (
          <Tap key={h} onPress={() => onFill(`${pad(h)}:00`)} give={0.99} accessibilityRole="button" style={{ flexDirection: 'row', gap: 12, minHeight: 46 }}>
            <Text style={{ width: 44, color: lines.length ? c.text : c.muted, fontSize: 13, fontWeight: lines.length ? '700' : '400', paddingTop: 3, writingDirection: 'ltr' }}>{pad(h)}:00</Text>
            <View style={{ alignItems: 'center', width: 12 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 7, backgroundColor: lines.length ? c.primary : c.bg, borderWidth: 2, borderColor: lines.length ? c.primary : c.border }} />
              {i < hours.length - 1 ? <View style={{ flex: 1, width: 2, backgroundColor: c.border }} /> : null}
            </View>
            <View style={{ flex: 1, paddingBottom: 14, gap: 4 }}>
              {lines.length ? lines.map((x, k) => <Txt key={k}>{x}</Txt>) : <Txt v="muted">{t.muse.empty}</Txt>}
            </View>
            {lines.length ? null : <Ionicons name="create-outline" size={17} color={c.muted} style={{ marginTop: 4 }} />}
          </Tap>
        );
      })}
    </View>
  );
}
