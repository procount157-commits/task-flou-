// The journal's arithmetic, kept apart from screens and storage so it can be tested on its own.
export type MoodKey = 'terrible' | 'bad' | 'okay' | 'good' | 'great';
export const MOOD_ORDER: MoodKey[] = ['terrible', 'bad', 'okay', 'good', 'great'];
export const MOOD_COLORS: Record<MoodKey, string> = { terrible: '#c2413b', bad: '#d98324', okay: '#b7a12c', good: '#4c9a5b', great: '#2f8f9d' };

export type Thought = { id: string; time: string; text: string; q?: string; audio?: string; photo?: string; source?: 'hour' | 'prompt' | 'free' | 'mic' };
export type Entry = {
  date: string; mood?: MoodKey; energy?: number; content?: string; story?: string; gratitude?: string; wins?: string; improvements?: string;
  tomorrow_focus?: string; tags?: string[]; audio_urls?: string[]; thoughts?: Thought[];
};

const shiftDay = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const TEXTS = ['content', 'story', 'gratitude', 'wins', 'improvements', 'tomorrow_focus'] as const;

export const isWritten = (e?: Entry) => !!e && (!!e.mood || !!e.thoughts?.length || !!e.audio_urls?.length || TEXTS.some((k) => !!e[k]?.trim()));
export const entryText = (e: Entry) => [...TEXTS.map((k) => e[k]), ...(e.thoughts ?? []).flatMap((t) => [t.text, t.q])].filter(Boolean).join(' \n ');
export const wordsIn = (e: Entry) => [...TEXTS.map((k) => e[k]), ...(e.thoughts ?? []).map((t) => t.text)].filter(Boolean).join(' ').split(/\s+/).filter(Boolean).length;
/** One line that stands for the whole day in a list. */
export const excerpt = (e: Entry) => (e.story || e.content || e.thoughts?.find((t) => t.text)?.text || e.wins || e.gratitude || e.tomorrow_focus || e.improvements || '').trim();

/** Days in a row with something written. Today not written yet does not break the run. */
export function streak(entries: Entry[], today: string): number {
  const days = new Set(entries.filter(isWritten).map((e) => e.date));
  let d = days.has(today) ? today : shiftDay(today, -1);
  let n = 0;
  while (days.has(d)) {
    n++;
    d = shiftDay(d, -1);
  }
  return n;
}

export type Memory = { entry: Entry; kind: 'week' | 'month' | 'year'; years: number };
/** What was written a week, a month, and any number of years ago today. */
export function memories(entries: Entry[], today: string): Memory[] {
  const at = new Map(entries.filter(isWritten).map((e) => [e.date, e]));
  const out: Memory[] = [];
  const [y, m, d] = today.split('-');
  for (let n = 1; n <= 20; n++) {
    const e = at.get(`${Number(y) - n}-${m}-${d}`);
    if (e) out.push({ entry: e, kind: 'year', years: n });
  }
  const pm = Number(m) === 1 ? `${Number(y) - 1}-12-${d}` : `${y}-${String(Number(m) - 1).padStart(2, '0')}-${d}`;
  if (at.has(pm)) out.push({ entry: at.get(pm)!, kind: 'month', years: 0 });
  const w = at.get(shiftDay(today, -7));
  if (w) out.push({ entry: w, kind: 'week', years: 0 });
  return out;
}

// Letters people type interchangeably are folded, so «مكتبه» finds «مكتبة».
const fold = (s: string) => s.toLowerCase().replace(/[أإآا]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[ً-ْ]/g, '');
export function searchEntries<E extends Entry>(entries: E[], query: string, mood?: MoodKey | null): E[] {
  const needle = fold(query.trim());
  return entries
    .filter((e) => isWritten(e) && (!mood || e.mood === mood) && (!needle || e.date.includes(needle) || fold(entryText(e)).includes(needle)))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export type MonthStats = { days: number; words: number; thoughts: number; mood?: MoodKey; average?: number };
export function monthStats(entries: Entry[], ym: string): MonthStats {
  const mine = entries.filter((e) => e.date.startsWith(ym) && isWritten(e));
  const moods = mine.map((e) => e.mood).filter((x): x is MoodKey => !!x);
  const count = (m: MoodKey) => moods.filter((x) => x === m).length;
  return {
    days: mine.length,
    words: mine.reduce((n, e) => n + wordsIn(e), 0),
    thoughts: mine.reduce((n, e) => n + (e.thoughts?.length ?? 0), 0),
    mood: moods.length ? [...MOOD_ORDER].sort((a, b) => count(b) - count(a))[0] : undefined,
    average: moods.length ? moods.reduce((n, m) => n + MOOD_ORDER.indexOf(m), 0) / moods.length : undefined,
  };
}

/** Thoughts in the order of the day; two in the same minute stay in the order they were written. */
export const sortThoughts = (xs: Thought[]) => xs.map((x, i) => ({ x, i })).sort((a, b) => a.x.time.localeCompare(b.x.time) || a.i - b.i).map((o) => o.x);

/** The same prompt all day, a different one tomorrow; `turn` steps to another on request. */
export const promptOf = (bank: string[], date: string, turn = 0) =>
  bank.length ? bank[(Math.floor(Date.parse(`${date}T12:00:00Z`) / 86400000) * 7 + turn) % bank.length] : '';
