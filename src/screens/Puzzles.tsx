import { Ionicons } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
import { Accelerometer } from 'expo-sensors';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeInDown, ZoomIn, interpolateColor, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AlarmRules, PUZZLE_KINDS, Puzzle, PuzzleKind, makePuzzle, nextKind, slideMove, slideSolved } from '@/core/puzzles';
import { GOAL_METRES, metresWalked, walkDone, walkSample, walkStart } from '@/core/walk';
import { useLang } from '@/ctx/Lang';
import { wakeLines } from '@/lib/museBank';
import { alarmWalking, duckAlarm } from '@/lib/phonelock';
import { OUT, Tap, haptic } from '@/ui/motion';
import { Text } from '@/ui/text';

const WHITE = '#ffffff';
const GLASS = 'rgba(255,255,255,0.13)';
const LINE = 'rgba(255,255,255,0.28)';
// the sky over the solving: night when the alarm goes off, lighter with every puzzle done
const SKY = ['#0c1330', '#33294f', '#8f4630'];
const PADS = ['#4f86f7', '#3fb27f', '#f2b134', '#ef6461'];

type Play<K extends PuzzleKind> = { p: Extract<Puzzle, { kind: K }>; size: number; onSolved: () => void; onWrong: () => void };

function Choices({ p, onSolved, onWrong }: Play<'math' | 'series'>) {
  const shown = p.kind === 'math' ? `${p.text} = ?` : `${p.terms.join('   ')}   ?`;
  return (
    <View style={{ gap: 28, alignItems: 'center', alignSelf: 'stretch' }}>
      <Text style={{ color: WHITE, fontSize: p.kind === 'math' ? 42 : 32, fontWeight: '700', writingDirection: 'ltr', textAlign: 'center' }}>{shown}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}>
        {p.choices.map((n) => (
          <Tap key={n} onPress={() => (n === p.answer ? onSolved() : onWrong())} give={0.94} accessibilityRole="button" style={{ width: '46%', paddingVertical: 20, borderRadius: 18, backgroundColor: WHITE, alignItems: 'center' }}>
            <Text style={{ fontSize: 28, fontWeight: '700', color: SKY[0] }}>{n}</Text>
          </Tap>
        ))}
      </View>
    </View>
  );
}

/** Shows the pattern once more: forgetting it half asleep should cost a few seconds, not the round. */
function Again({ onPress }: { onPress: () => void }) {
  const { t } = useLang();
  return (
    <Tap onPress={onPress} feel="tick" accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 18 }}>
      <Ionicons name="refresh" size={18} color={WHITE} />
      <Text style={{ color: WHITE, fontSize: 16 }}>{t.puzzle.again}</Text>
    </Tap>
  );
}

function MemoryTile({ side, on, flip, onPress, label }: { side: number; on: boolean; flip: boolean; onPress: () => void; label: string }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withTiming(on ? 1 : 0, { duration: 220, easing: OUT });
  }, [on, v]);
  const s = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(v.value, [0, 1], ['rgba(255,255,255,0.13)', '#ffd27a']), transform: [{ scale: 1 - Math.sin(v.value * Math.PI) * 0.08 }] }));
  return (
    <Pressable onPress={onPress} disabled={!flip} accessibilityRole="button" accessibilityLabel={label}>
      <Animated.View style={[{ width: side, height: side, borderRadius: 14 }, s]} />
    </Pressable>
  );
}

function Memory({ p, size, onSolved, onWrong }: Play<'memory'>) {
  const { t } = useLang();
  const [watching, setWatching] = useState(true);
  const [found, setFound] = useState<number[]>([]);
  const [shows, setShows] = useState(0);
  useEffect(() => {
    setWatching(true);
    setFound([]);
    const id = setTimeout(() => setWatching(false), 1100 + p.lit.length * 320);
    return () => clearTimeout(id);
  }, [p, shows]);
  const side = (size - (p.size - 1) * 10) / p.size;
  const press = (i: number) => {
    if (found.includes(i)) return;
    if (!p.lit.includes(i)) return onWrong();
    haptic.tick();
    const next = [...found, i];
    setFound(next);
    if (next.length === p.lit.length) setTimeout(onSolved, 260);
  };
  return (
    <View style={{ gap: 16, alignItems: 'center' }}>
      <Text style={{ color: WHITE, fontSize: 16 }}>{watching ? t.puzzle.watch : `${t.puzzle.yourTurn} · ${found.length}/${p.lit.length}`}</Text>
      <View style={{ width: size, flexDirection: 'row', flexWrap: 'wrap', gap: 10, direction: 'ltr' }}>
        {Array.from({ length: p.size ** 2 }, (_, i) => (
          <MemoryTile key={i} side={side - 0.1} on={watching ? p.lit.includes(i) : found.includes(i)} flip={!watching} onPress={() => press(i)} label={`${i + 1}`} />
        ))}
      </View>
      <View style={{ opacity: watching ? 0 : 1 }} pointerEvents={watching ? 'none' : 'auto'}><Again onPress={() => setShows((n) => n + 1)} /></View>
    </View>
  );
}

function Pad({ color, side, lit, onPress, disabled, label }: { color: string; side: number; lit: number; onPress: () => void; disabled: boolean; label: string }) {
  const v = useSharedValue(0);
  // `lit` counts flashes, so the same colour twice in a row flashes twice
  useEffect(() => {
    if (lit) v.value = withSequence(withTiming(1, { duration: 110 }), withTiming(1, { duration: 200 }), withTiming(0, { duration: 180 }));
  }, [lit, v]);
  const s = useAnimatedStyle(() => ({ opacity: 0.42 + v.value * 0.58, transform: [{ scale: 0.96 + v.value * 0.04 }] }));
  return (
    <Pressable onPressIn={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}>
      <Animated.View style={[{ width: side, height: side, borderRadius: 26, backgroundColor: color }, s]} />
    </Pressable>
  );
}

function Simon({ p, size, onSolved, onWrong }: Play<'simon'>) {
  const { t } = useLang();
  const [flash, setFlash] = useState<{ pad: number; n: number }>({ pad: -1, n: 0 });
  const [turn, setTurn] = useState(false);
  const [at, setAt] = useState(0);
  const [shows, setShows] = useState(0);
  const blink = useCallback((pad: number) => setFlash((f) => ({ pad, n: f.n + 1 })), []);
  useEffect(() => {
    setTurn(false);
    setAt(0);
    const ids = p.seq.map((pad, i) => setTimeout(() => blink(pad), 600 + i * 620));
    ids.push(setTimeout(() => setTurn(true), 600 + p.seq.length * 620));
    return () => ids.forEach(clearTimeout);
  }, [p, blink, shows]);
  const side = (size - 14) / 2;
  const press = (pad: number) => {
    blink(pad);
    haptic.tick();
    if (p.seq[at] !== pad) return onWrong();
    if (at + 1 === p.seq.length) {
      setTurn(false);
      setTimeout(onSolved, 320);
    } else setAt(at + 1);
  };
  return (
    <View style={{ gap: 16, alignItems: 'center' }}>
      <Text style={{ color: WHITE, fontSize: 16 }}>{turn ? `${t.puzzle.yourTurn} · ${at}/${p.seq.length}` : t.puzzle.watch}</Text>
      <View style={{ width: size, flexDirection: 'row', flexWrap: 'wrap', gap: 14, direction: 'ltr' }}>
        {PADS.map((color, i) => <Pad key={i} color={color} side={side - 0.1} lit={flash.pad === i ? flash.n : 0} disabled={!turn} onPress={() => press(i)} label={`${i + 1}`} />)}
      </View>
      <View style={{ opacity: turn ? 1 : 0 }} pointerEvents={turn ? 'auto' : 'none'}><Again onPress={() => setShows((n) => n + 1)} /></View>
    </View>
  );
}

function Order({ p, size, onSolved }: Play<'order'>) {
  const [next, setNext] = useState(1);
  const cols = p.cells.length === 9 ? 3 : 4;
  const side = (size - (cols - 1) * 10) / cols;
  const press = (n: number) => {
    if (n < next) return;
    if (n !== next) {
      haptic.bad();
      return setNext(1);
    }
    haptic.tick();
    setNext(n + 1);
    if (n === p.cells.length) setTimeout(onSolved, 180);
  };
  return (
    <View style={{ width: size, flexDirection: 'row', flexWrap: 'wrap', gap: 10, direction: 'ltr' }}>
      {p.cells.map((n) => {
        const done = n < next;
        return (
          <Tap key={n} onPress={() => press(n)} give={0.9} accessibilityRole="button" accessibilityState={{ selected: done }} style={{ width: side - 0.1, height: side * 0.86, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? GLASS : WHITE }}>
            <Text style={{ fontSize: 26, fontWeight: '700', color: done ? 'rgba(255,255,255,0.45)' : SKY[0] }}>{n}</Text>
          </Tap>
        );
      })}
    </View>
  );
}

function SlideTile({ n, i, side, gap, onPress }: { n: number; i: number; side: number; gap: number; onPress: () => void }) {
  const x = useSharedValue((i % 3) * (side + gap));
  const y = useSharedValue(Math.floor(i / 3) * (side + gap));
  useEffect(() => {
    x.value = withTiming((i % 3) * (side + gap), { duration: 150, easing: OUT });
    y.value = withTiming(Math.floor(i / 3) * (side + gap), { duration: 150, easing: OUT });
  }, [i, side, gap, x, y]);
  const s = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }] }));
  const home = n === i + 1;
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: side, height: side }, s]}>
      <Pressable onPressIn={onPress} accessibilityRole="button" accessibilityLabel={String(n)} style={{ flex: 1, borderRadius: 16, backgroundColor: home ? '#ffd27a' : WHITE, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 34, fontWeight: '700', color: SKY[0] }}>{n}</Text>
      </Pressable>
    </Animated.View>
  );
}

function Slide({ p, size, onSolved }: Play<'slide'>) {
  const [tiles, setTiles] = useState(p.tiles);
  const gap = 8;
  const side = (size - gap * 2) / 3;
  const press = (i: number) => {
    const next = slideMove(tiles, i, p.size);
    if (next === tiles) return;
    haptic.tick();
    setTiles(next);
    if (slideSolved(next)) setTimeout(onSolved, 320);
  };
  return (
    <View style={{ width: size, height: size, direction: 'ltr' }}>
      <View style={{ position: 'absolute', top: -10, left: -10, right: -10, bottom: -10, borderRadius: 24, backgroundColor: GLASS }} />
      {tiles.map((n, i) => (n ? <SlideTile key={n} n={n} i={i} side={side} gap={gap} onPress={() => press(i)} /> : null))}
    </View>
  );
}

function Word({ p, onSolved }: Play<'word'>) {
  const { t, dir } = useLang();
  const [used, setUsed] = useState<number[]>([]);
  const built = used.map((id) => p.letters.find((l) => l.id === id)!.ch).join('');
  const press = (id: number) => {
    const next = [...used, id];
    haptic.tick();
    setUsed(next);
    if (next.length < p.letters.length) return;
    if (next.map((k) => p.letters.find((l) => l.id === k)!.ch).join('') === p.word) return void setTimeout(onSolved, 350);
    haptic.bad();
    setTimeout(() => setUsed([]), 450);
  };
  return (
    <View style={{ gap: 22, alignItems: 'center', alignSelf: 'stretch', direction: dir }}>
      <View style={{ minHeight: 84, alignSelf: 'stretch', borderRadius: 18, borderWidth: 1.5, borderColor: LINE, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: WHITE, fontSize: 40, fontWeight: '700' }}>{built || ' '}</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
        {p.letters.map((l) => {
          const gone = used.includes(l.id);
          return (
            <Tap key={l.id} onPress={() => press(l.id)} disabled={gone} give={0.88} accessibilityRole="button" accessibilityLabel={l.ch} style={{ width: 62, height: 68, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: gone ? GLASS : WHITE }}>
              <Text style={{ fontSize: 30, fontWeight: '700', color: gone ? 'transparent' : SKY[0] }}>{l.ch}</Text>
            </Tap>
          );
        })}
      </View>
      <Tap onPress={() => setUsed([])} accessibilityRole="button" style={{ paddingVertical: 8, paddingHorizontal: 18 }}><Text style={{ color: WHITE, fontSize: 16 }}>{t.puzzle.clear}</Text></Tap>
    </View>
  );
}

function Odd({ p, size, onSolved, onWrong }: Play<'odd'>) {
  const gap = 10;
  const side = (size - (p.size - 1) * gap) / p.size;
  return (
    <View style={{ width: size, flexDirection: 'row', flexWrap: 'wrap', gap, direction: 'ltr' }}>
      {Array.from({ length: p.size ** 2 }, (_, i) => (
        <Tap key={i} onPress={() => (i === p.odd ? onSolved() : onWrong())} give={0.9} accessibilityRole="button" accessibilityLabel={`${i + 1}`}
          style={{ width: side - 0.1, height: side, borderRadius: 14, backgroundColor: `hsl(${p.hue}, 62%, ${i === p.odd ? 52 + p.shift : 52}%)` }} />
      ))}
    </View>
  );
}

const BOARDS: { [K in PuzzleKind]: React.ComponentType<Play<K>> } = { math: Choices as any, series: Choices as any, memory: Memory, simon: Simon, order: Order, slide: Slide, word: Word, odd: Odd };

/** Ten metres on foot, counted step by step; `onMissing` when this phone has no motion sensor. */
function Walk({ onDone, onMissing }: { onDone: () => void; onMissing: () => void }) {
  const { t, dir } = useLang();
  const state = useRef(walkStart());
  const [shown, setShown] = useState({ metres: 0, shaking: false });
  const over = useRef(false);
  useEffect(() => {
    let live = true;
    let sub: { remove: () => void } | undefined;
    Accelerometer.isAvailableAsync().then((ok) => {
      if (!live) return;
      if (!ok) return onMissing();
      Accelerometer.setUpdateInterval(50);
      sub = Accelerometer.addListener(({ x, y, z }) => {
        if (over.current) return;
        const was = state.current;
        const now = walkSample(was, Math.sqrt(x * x + y * y + z * z), Date.now());
        state.current = now;
        // twenty readings a second, but the screen is redrawn only when there is something new to say
        if (now.steps === was.steps && now.shaking === was.shaking) return;
        setShown({ metres: metresWalked(now), shaking: now.shaking });
        if (now.steps > was.steps) {
          haptic.tap();
          duckAlarm(true);
        }
        if (walkDone(now)) {
          over.current = true;
          setTimeout(onDone, 450);
        }
      });
    }).catch(() => live && onMissing());
    return () => {
      live = false;
      sub?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const left = Math.max(0, Math.ceil(GOAL_METRES - shown.metres));
  // the phone's own shaking would hide the steps, so it leaves gaps until the walk is over
  useEffect(() => {
    alarmWalking(true);
    return () => alarmWalking(false);
  }, []);
  const way = useSharedValue(0);
  useEffect(() => {
    way.value = withTiming(shown.metres / GOAL_METRES, { duration: 450, easing: OUT });
  }, [shown.metres, way]);
  const bar = useAnimatedStyle(() => ({ width: `${way.value * 100}%` }));
  return (
    <View style={{ alignItems: 'center', gap: 12, alignSelf: 'stretch' }}>
      <Text style={{ color: WHITE, fontSize: 24, fontWeight: '700', textAlign: 'center' }}>{t.alarm.walk}</Text>
      <Text style={{ color: WHITE, fontSize: 104, lineHeight: 150, fontWeight: '700' }}>{left}</Text>
      <Text style={{ color: WHITE, fontSize: 18 }}>{t.alarm.metresLeft}</Text>
      <View style={{ alignSelf: 'stretch', marginTop: 18, direction: dir }}>
        <View style={{ height: 10, borderRadius: 5, backgroundColor: LINE, overflow: 'hidden' }}><Animated.View style={[{ height: 10, borderRadius: 5, backgroundColor: '#ffd27a' }, bar]} /></View>
      </View>
      <Text style={{ color: shown.shaking ? '#ffd27a' : 'rgba(255,255,255,0.8)', fontSize: 15, textAlign: 'center', minHeight: 50 }}>{shown.shaking ? t.alarm.noShaking : t.alarm.walkHow}</Text>
    </View>
  );
}

/** The wake-up lines, one at a time over whatever is being solved. */
function Lines() {
  const { lang, dir } = useLang();
  const [lines] = useState(() => wakeLines(lang));
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((n) => n + 1), 7000);
    return () => clearInterval(id);
  }, []);
  return (
    <View style={{ minHeight: 70, justifyContent: 'center', marginTop: 8 }}>
      <Animated.View key={i} entering={FadeIn.duration(600)}>
        <Text style={{ color: '#ffe3ae', fontSize: 19, lineHeight: 32, fontWeight: '600', textAlign: 'center', writingDirection: dir }}>{lines[i % lines.length]}</Text>
      </Animated.View>
    </View>
  );
}

/** Plays the alarm's rules out: the walk if asked for, then puzzle after puzzle until the last is solved. */
export function PuzzleRun({ rules: asked, heading, onDone, onQuit }: { rules: AlarmRules; heading?: string; onDone: (seconds: number) => void; onQuit?: () => void }) {
  const { t, lang, dir } = useLang();
  const { width, height } = useWindowDimensions();
  // the screen must not go dark halfway down the corridor
  useKeepAwake();
  // without a motion sensor the walk cannot be proved, so puzzles take its place and nothing stops for free
  const [rules, setRules] = useState(asked);
  const insets = useSafeAreaInsets();
  const size = Math.min(width - 56, height * 0.46, 380);
  const started = useRef(Date.now());
  const [walking, setWalking] = useState(rules.walk);
  const [round, setRound] = useState(0);
  const [needed, setNeeded] = useState(rules.rounds);
  const [missed, setMissed] = useState(false);
  // a failed round is replaced by another kind, so nobody brute-forces the same board
  const [turn, setTurn] = useState(0);
  const kind = useRef<PuzzleKind | null>(null);
  const puzzle = useMemo(() => {
    if (!rules.kinds.length) return null;
    kind.current = nextKind(rules.kinds, kind.current, Math.random);
    return makePuzzle(kind.current, rules.level, Math.random, lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn, rules]);

  const sky = useSharedValue(0);
  const shake = useSharedValue(0);
  useEffect(() => {
    sky.value = withTiming(needed ? round / needed : 0, { duration: 1200, easing: OUT });
  }, [round, needed, sky]);
  const bg = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(sky.value, [0, 0.5, 1], SKY) }));
  const jolt = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  const finish = () => onDone(Math.round((Date.now() - started.current) / 1000));
  const solved = () => {
    haptic.good();
    setMissed(false);
    setRound(round + 1);
    if (round + 1 >= needed) setTimeout(finish, 500);
    else setTurn((n) => n + 1);
  };
  const wrong = () => {
    haptic.bad();
    duckAlarm(false);
    shake.value = withSequence(withTiming(-10, { duration: 50 }), withTiming(10, { duration: 60 }), withTiming(-6, { duration: 50 }), withTiming(0, { duration: 60 }));
    setMissed(true);
    setNeeded((n) => Math.min(n + 1, rules.rounds + 3));
    setTurn((n) => n + 1);
  };
  const walked = () => {
    haptic.good();
    if (!rules.kinds.length) return finish();
    setWalking(false);
  };
  const noSensor = () => {
    if (!rules.kinds.length) {
      setRules({ ...rules, walk: false, kinds: PUZZLE_KINDS, rounds: 3 });
      setNeeded(3);
    }
    setWalking(false);
  };

  const Board = puzzle ? (BOARDS[puzzle.kind] as React.ComponentType<any>) : null;
  const over = round >= needed && !walking;
  return (
    // any touch softens the siren, which comes back by itself when the touching stops
    <Animated.View onTouchStart={() => duckAlarm(true)} style={[{ flex: 1, paddingTop: insets.top + 14, paddingBottom: insets.bottom + 18, paddingHorizontal: 24, direction: dir }, bg]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {onQuit ? <Tap onPress={onQuit} give={0.85} hitSlop={10} accessibilityRole="button" accessibilityLabel={t.puzzle.close}><Ionicons name="close" size={26} color={WHITE} /></Tap> : null}
        <View style={{ flex: 1, flexDirection: 'row', gap: 5 }}>
          {Array.from({ length: needed }, (_, i) => <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i < round ? '#ffd27a' : LINE }} />)}
        </View>
      </View>
      {heading ? <Text style={{ color: WHITE, fontSize: 30, fontWeight: '700', textAlign: 'center', marginTop: 18 }}>{heading}</Text> : null}
      {!onQuit ? <Lines /> : null}
      <Animated.View style={[{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 22 }, jolt]}>
        {walking ? <Walk onDone={walked} onMissing={noSensor} /> : puzzle && Board && !over ? (
          <Animated.View key={turn} entering={FadeInDown.duration(320)} style={{ alignItems: 'center', gap: 22, alignSelf: 'stretch' }}>
            <View style={{ gap: 4, alignItems: 'center' }}>
              <Text style={{ color: WHITE, fontSize: 22, fontWeight: '700', textAlign: 'center' }}>{t.puzzle.how[puzzle.kind]}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.78)', fontSize: 14, textAlign: 'center' }}>{missed ? t.puzzle.wrong : t.puzzle.round.replace('{n}', String(round + 1)).replace('{m}', String(needed))}</Text>
            </View>
            <Board p={puzzle} size={size} onSolved={solved} onWrong={wrong} />
          </Animated.View>
        ) : <Animated.View entering={ZoomIn.duration(320)}><Ionicons name="sunny" size={96} color="#ffd27a" /></Animated.View>}
      </Animated.View>
      {!onQuit && !walking ? <Text style={{ color: 'rgba(255,255,255,0.72)', fontSize: 12, textAlign: 'center' }}>{t.puzzle.quiet}</Text> : null}
    </Animated.View>
  );
}

/** After the last puzzle: how long it took, the first thing to do, and a way straight into the day. */
export function Awake({ seconds, task, onDay, onWrite, onClose }: { seconds: number; task?: { title: string; time?: string }; onDay: () => void; onWrite: () => void; onClose: () => void }) {
  const { t, dir } = useLang();
  const insets = useSafeAreaInsets();
  const took = seconds < 90 ? t.puzzle.seconds.replace('{n}', String(seconds)) : t.puzzle.minutes.replace('{n}', String(Math.round(seconds / 60)));
  return (
    <View style={{ flex: 1, backgroundColor: SKY[2], paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24, paddingHorizontal: 26, direction: dir }}>
      <Animated.View entering={FadeIn.duration(500)} style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 }}>
        <Ionicons name="sunny" size={84} color="#ffd27a" />
        <Text style={{ color: WHITE, fontSize: 40, fontWeight: '700' }}>{t.puzzle.morning}</Text>
        <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 17 }}>{t.puzzle.woke.replace('{n}', took)}</Text>
        {task ? (
          <View style={{ alignSelf: 'stretch', marginTop: 26, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.18)', padding: 16, gap: 4 }}>
            <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 13, textAlign: dir === 'rtl' ? 'right' : 'left' }}>{t.puzzle.firstTask}</Text>
            <Text style={{ color: WHITE, fontSize: 19, fontWeight: '600', textAlign: dir === 'rtl' ? 'right' : 'left' }}>{task.title}{task.time ? ` · ${task.time}` : ''}</Text>
          </View>
        ) : null}
      </Animated.View>
      <View style={{ gap: 10 }}>
        <Tap onPress={onDay} feel="tap" accessibilityRole="button" style={{ backgroundColor: WHITE, borderRadius: 16, paddingVertical: 16, alignItems: 'center' }}><Text style={{ color: SKY[2], fontSize: 18, fontWeight: '700' }}>{t.puzzle.startDay}</Text></Tap>
        <Tap onPress={onWrite} accessibilityRole="button" style={{ backgroundColor: 'rgba(0,0,0,0.18)', borderRadius: 16, paddingVertical: 15, alignItems: 'center' }}><Text style={{ color: WHITE, fontSize: 16, fontWeight: '600' }}>{t.puzzle.writeFirst}</Text></Tap>
        <Tap onPress={onClose} accessibilityRole="button" style={{ paddingVertical: 10, alignItems: 'center' }}><Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 15 }}>{t.puzzle.close}</Text></Tap>
      </View>
    </View>
  );
}
