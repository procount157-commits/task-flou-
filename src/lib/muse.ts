import { today } from './dates';
import { db, kv } from './db';
import type { Lang, Translations } from './i18n';
import { InvokeLLM } from './integrations';
import { MuseKind, MuseQuestion, museBank, pauseLines } from './museBank';
import type { HourlyCard } from './phonelock';

const KINDS: MuseKind[] = ['aware', 'alert', 'drive'];
const openGoals = async () => (await db.list('Goal')).filter((g) => g.status !== 'completed' && g.status !== 'cancelled');

/** Once a day the AI writes a few questions about the user's own goals; they go ahead of the built-in ones. */
export async function refreshMuse(lang: Lang): Promise<boolean> {
  const day = today();
  if ((await kv.get<{ day: string }>('muse:mine', { day: '' })).day === day) return false;
  const goals = (await openGoals()).slice(0, 5);
  if (!goals.length) return false;
  const out = await InvokeLLM(
    `A person is asked one short question each hour to wake up their awareness. Their goals: ${goals.map((g) => g.title).join('; ')}.\n` +
      `Write 9 questions in ${lang === 'ar' ? 'simple, warm Modern Standard Arabic' : 'plain English'}, each at most 12 words and naming or clearly touching one of these goals. ` +
      'Three of each kind: aware (notice what you are doing and whether it serves you), alert (something is slipping: delay, distraction, lost time), drive (encouragement to take the next small step). ' +
      'Never insult, never mention death, illness or religion.\nReply ONLY with a JSON array: [{"q": "...", "kind": "aware|alert|drive"}]',
    0.9,
  );
  const m = out.match(/\[[\s\S]*\]/);
  const items = (m ? (JSON.parse(m[0]) as MuseQuestion[]) : []).filter((x) => typeof x?.q === 'string' && x.q.trim() && x.q.length < 120 && KINDS.includes(x.kind)).slice(0, 9);
  if (!items.length) return false;
  await kv.set('muse:mine', { day, items });
  return true;
}

export const myMuse = async (lang: Lang) => museBank(lang, (await kv.get<{ items?: MuseQuestion[] }>('muse:mine', {})).items ?? []);

/** Everything the phone needs to ask the hour's question and run its timer while the app is closed. */
export async function hourlyCard(t: Translations, lang: Lang, every = 1, tone = 'harp'): Promise<HourlyCard> {
  const goals = await openGoals();
  return { ...t.muse.card, muse: await myMuse(lang), goal: (goals.find((g) => g.priority === 'high') ?? goals[0])?.title, every, tone, pause: pauseLines(lang) };
}
