import { Thought, entryText, isWritten, sortThoughts } from '../core/journal';
import { nowTime } from './dates';
import { db } from './db';
import type { Lang } from './i18n';
import { InvokeLLM } from './integrations';
import type { JournalEntry } from './types';

// Two thoughts can arrive at once (the card, the microphone, the screen): each change waits for the one
// before it, so a day never ends up with two records or loses a line.
let chain: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(run: () => Promise<T>): Promise<T> => {
  const next = chain.then(run, run);
  chain = next.catch(() => {});
  return next;
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const dayOf = async (date: string) => (await db.list('JournalEntry')).find((e) => e.date === date);

async function write(date: string, change: (e?: JournalEntry) => Partial<JournalEntry>) {
  const e = await dayOf(date);
  if (e) await db.update('JournalEntry', e.id, change(e));
  else await db.create('JournalEntry', { date, ...change() });
}

export const updateDay = (date: string, patch: Partial<JournalEntry>) => inTurn(() => write(date, () => patch));

export const addThought = (date: string, th: Omit<Thought, 'id' | 'time'> & { time?: string }) =>
  inTurn(async () => {
    const made: Thought = { ...th, id: uid(), time: th.time ?? nowTime() };
    await write(date, (e) => ({ thoughts: sortThoughts([...(e?.thoughts ?? []), made]) }));
    return made.id;
  });
export const putThought = (date: string, th: Thought) => inTurn(() => write(date, (e) => ({ thoughts: sortThoughts([...(e?.thoughts ?? []).filter((x) => x.id !== th.id), th]) })));
export const removeThought = (date: string, id: string) =>
  inTurn(async () => {
    const e = await dayOf(date);
    if (!e) return;
    const thoughts = (e.thoughts ?? []).filter((x) => x.id !== id);
    // a day left with nothing in it is not a written day
    if (!isWritten({ ...e, thoughts })) await db.remove('JournalEntry', e.id);
    else await db.update('JournalEntry', e.id, { thoughts });
  });

const inLang = (lang: Lang) => (lang === 'ar' ? 'Arabic' : 'English');

/** The day told in the first person from what was written, logged and finished. */
export async function writeStory(date: string, lang: Lang): Promise<string> {
  const e = await dayOf(date);
  const logs = (await db.list('ActivityLog')).filter((l) => l.date === date);
  const done = (await db.list('DailyTask')).filter((x) => x.date === date && x.completed && !x.parent_id);
  return InvokeLLM(
    `Write a diary entry for ${date} in first person, in ${inLang(lang)}, 80 to 160 words, warm and plain, as the person would say it. Use ONLY the facts below; never invent events, names or feelings. ` +
      'If there is little, write little. No title, no Markdown, no advice.\n' +
      `Mood: ${e?.mood ?? 'not said'}. Energy: ${e?.energy ?? 'not said'}.\n` +
      `Notes: ${(e?.thoughts ?? []).map((x) => `${x.time} ${x.q ? `[asked: ${x.q}] ` : ''}${x.text}`).join(' | ') || 'none'}\n` +
      `Written: ${e ? entryText({ ...e, thoughts: [], story: undefined }) || 'none' : 'none'}\n` +
      `Hours: ${logs.map((l) => `${l.time} ${l.text ?? ''}`).join(' | ') || 'none'}\nFinished tasks: ${done.map((x) => x.title).join('; ') || 'none'}`,
    0.6,
  );
}

/** What a month of entries says: patterns, not a retelling. */
export async function readMonth(ym: string, lang: Lang): Promise<string> {
  const mine = (await db.list('JournalEntry')).filter((e) => e.date.startsWith(ym) && isWritten(e)).sort((a, b) => a.date.localeCompare(b.date));
  return InvokeLLM(
    `These are one person's diary entries for ${ym}. Write in ${inLang(lang)}, addressing them as "you", plain text without Markdown, four short paragraphs: what lifted them, what drained them, a pattern they may not have noticed, and one gentle suggestion. ` +
      'Base every point on the entries; if there are few, say so and keep it short. Do not diagnose.\n\n' +
      mine.map((e) => `${e.date} mood=${e.mood ?? '-'} energy=${e.energy ?? '-'}: ${entryText(e).slice(0, 500)}`).join('\n').slice(0, 14000),
    0.5,
  );
}
