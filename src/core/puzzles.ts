// The alarm's puzzles as plain data: made here, solved on screen. Every random choice comes from the
// `rng` passed in, so a test can replay any puzzle.
export type PuzzleKind = 'math' | 'series' | 'memory' | 'simon' | 'order' | 'slide' | 'word' | 'odd';
export const PUZZLE_KINDS: PuzzleKind[] = ['memory', 'simon', 'slide', 'order', 'word', 'odd', 'series', 'math'];
export type Level = 1 | 2 | 3;
export type Rng = () => number;

export type Puzzle =
  | { kind: 'math'; text: string; answer: number; choices: number[] }
  | { kind: 'series'; terms: number[]; answer: number; choices: number[] }
  | { kind: 'memory'; size: number; lit: number[] }
  | { kind: 'simon'; seq: number[] }
  | { kind: 'order'; cells: number[] }
  | { kind: 'slide'; size: number; tiles: number[] }
  | { kind: 'word'; word: string; letters: { id: number; ch: string }[] }
  | { kind: 'odd'; size: number; odd: number; hue: number; shift: number };

const int = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
export function shuffle<T>(xs: T[], rng: Rng): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Four answers close enough to each other that guessing by size does not work.
function choicesFor(answer: number, step: number, rng: Rng) {
  const set = new Set([answer]);
  for (const d of shuffle([-2 * step, -step, step, 2 * step, -1, 1, 10, -10].filter((d) => d !== 0), rng)) {
    if (set.size === 4) break;
    set.add(answer + d);
  }
  return shuffle([...set], rng);
}

export const WORDS: Record<'ar' | 'en', string[][]> = {
  ar: [
    ['شمس', 'فجر', 'نور', 'أمل', 'عزم', 'هدف', 'صبر', 'نجاح', 'قوة', 'حلم'],
    ['صباح', 'نشاط', 'إنجاز', 'طموح', 'حياة', 'بداية', 'شروق', 'إرادة', 'تركيز', 'نهوض'],
    ['استيقاظ', 'مثابرة', 'انطلاقة', 'اجتهاد', 'مسؤولية', 'انضباط', 'استمرار', 'تخطيط', 'انتصار', 'ازدهار'],
  ],
  en: [
    ['dawn', 'hope', 'goal', 'wake', 'rise', 'plan'],
    ['energy', 'morning', 'focus', 'dream', 'power', 'start'],
    ['progress', 'discipline', 'momentum', 'sunrise', 'achieve', 'courage'],
  ],
};

export const slideSolved = (tiles: number[]) => tiles.every((v, i) => v === (i + 1) % tiles.length);
/** The board after pressing tile `i`, or the same board when that tile has nowhere to go. 0 is the gap. */
export function slideMove(tiles: number[], i: number, size: number): number[] {
  const gap = tiles.indexOf(0);
  const near = Math.abs(Math.floor(i / size) - Math.floor(gap / size)) + Math.abs((i % size) - (gap % size)) === 1;
  if (!near) return tiles;
  const next = [...tiles];
  [next[i], next[gap]] = [next[gap], next[i]];
  return next;
}

export function makePuzzle(kind: PuzzleKind, level: Level, rng: Rng, lang: 'ar' | 'en' = 'ar'): Puzzle {
  switch (kind) {
    case 'math': {
      const a = int(rng, 3 + level * 3, 8 + level * 6);
      const b = int(rng, 2 + level, 4 + level * 2);
      const c = int(rng, 4, 12 * level);
      const answer = level === 1 ? a + b + c : a * b + c;
      return { kind, text: level === 1 ? `${a} + ${b} + ${c}` : `${a} × ${b} + ${c}`, answer, choices: choicesFor(answer, b, rng) };
    }
    case 'series': {
      const start = int(rng, 1, 9);
      const step = int(rng, 2, 3 + level * 2);
      const grow = level === 3 ? int(rng, 1, 3) : 0;
      const ratio = level === 2 && rng() < 0.4 ? 2 : 1;
      const terms = [start];
      for (let i = 1; i < 6; i++) terms.push(ratio === 2 ? terms[i - 1] * 2 : terms[i - 1] + step + grow * (i - 1));
      const answer = terms.pop()!;
      return { kind, terms, answer, choices: choicesFor(answer, step, rng) };
    }
    case 'memory': {
      const size = level === 1 ? 3 : 4;
      return { kind, size, lit: shuffle(Array.from({ length: size * size }, (_, i) => i), rng).slice(0, 3 + level).sort((x, y) => x - y) };
    }
    case 'simon':
      return { kind, seq: Array.from({ length: 3 + level }, () => int(rng, 0, 3)) };
    case 'order':
      return { kind, cells: shuffle(Array.from({ length: level === 1 ? 9 : level === 2 ? 12 : 16 }, (_, i) => i + 1), rng) };
    case 'slide': {
      // walked backwards from the solved board, so it can always be solved
      const size = 3;
      let tiles = Array.from({ length: 9 }, (_, i) => (i + 1) % 9);
      let last = -1;
      for (let n = 0; n < [5, 9, 18][level - 1] || slideSolved(tiles); n++) {
        const gap = tiles.indexOf(0);
        const open = tiles.map((_, i) => i).filter((i) => i !== last && slideMove(tiles, i, size) !== tiles);
        last = gap;
        tiles = slideMove(tiles, open[int(rng, 0, open.length - 1)], size);
      }
      return { kind, size, tiles };
    }
    case 'word': {
      const list = WORDS[lang][level - 1];
      const word = list[int(rng, 0, list.length - 1)];
      const letters = [...word].map((ch, id) => ({ id, ch }));
      let mixed = shuffle(letters, rng);
      for (let i = 0; i < 20 && mixed.map((l) => l.ch).join('') === word; i++) mixed = shuffle(letters, rng);
      return { kind, word, letters: mixed };
    }
    case 'odd': {
      const size = 2 + level;
      return { kind, size, odd: int(rng, 0, size * size - 1), hue: int(rng, 0, 359), shift: [22, 14, 9][level - 1] };
    }
  }
}

export type AlarmChallenge = 'steps' | 'math' | 'puzzles' | 'both';
export type AlarmRules = { walk: boolean; kinds: PuzzleKind[]; rounds: number; level: Level };
/** What an alarm asks for. Alarms saved before the puzzles existed keep meaning what they meant. */
export function alarmRules(a: { challenge: AlarmChallenge; puzzles?: PuzzleKind[]; rounds?: number; level?: Level }): AlarmRules {
  const picked = (a.puzzles ?? []).filter((k) => PUZZLE_KINDS.includes(k));
  return {
    walk: a.challenge === 'steps' || a.challenge === 'both',
    kinds: a.challenge === 'steps' ? [] : a.challenge === 'math' && !picked.length ? ['math'] : picked.length ? picked : PUZZLE_KINDS,
    rounds: a.challenge === 'steps' ? 0 : Math.min(8, Math.max(1, a.rounds ?? 3)),
    level: a.level ?? 2,
  };
}

/** The next round's kind: any allowed one except the round just played, when there is a choice. */
export function nextKind(kinds: PuzzleKind[], last: PuzzleKind | null, rng: Rng): PuzzleKind {
  const pool = kinds.length > 1 ? kinds.filter((k) => k !== last) : kinds;
  return pool[Math.floor(rng() * pool.length)];
}
