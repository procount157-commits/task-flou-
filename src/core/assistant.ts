// The assistant that acts (like ClickUp Brain): the model answers in prose and, when asked to plan or
// write something down, adds an ```actions``` block. Nothing here touches storage: the screen shows the
// proposed actions and only the ones the person approves are applied.
import { arr, num, obj, oneOf, pattern, str, validate } from './schema';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const ACTION_LEVELS = ['life', 'ten_years', 'three_years', 'one_year', 'three_months', 'one_month', 'one_week'] as const;

const TaskA = obj({ type: oneOf(['task'] as const, false), title: str({ min: 1, max: 200 }), date: pattern(DATE, false), time: pattern(TIME), minutes: num({ min: 5, max: 600, int: true, optional: true }), priority: oneOf(['low', 'medium', 'high'] as const), goal: str({ optional: true, max: 200 }), steps: arr(str({ min: 1, max: 160 }), { optional: true, max: 12 }) });
const NoteA = obj({ type: oneOf(['note'] as const, false), title: str({ min: 1, max: 200 }), lines: arr(str({ max: 600 }), { min: 1, max: 80 }) });
const GoalA = obj({ type: oneOf(['goal'] as const, false), title: str({ min: 1, max: 200 }), level: oneOf(ACTION_LEVELS, false), parent: str({ optional: true, max: 200 }), due_date: pattern(DATE), description: str({ optional: true, max: 600 }), target_value: num({ min: 0, optional: true }), unit: str({ optional: true, max: 30 }) });
const HabitA = obj({ type: oneOf(['habit'] as const, false), title: str({ min: 1, max: 200 }), time: pattern(TIME), daily_count: num({ min: 1, max: 20, int: true, optional: true }), minutes: num({ min: 1, max: 240, int: true, optional: true }), goal: str({ optional: true, max: 200 }) });
const DoneA = obj({ type: oneOf(['done'] as const, false), task: str({ min: 1, max: 200 }) });
const MoveA = obj({ type: oneOf(['move'] as const, false), task: str({ min: 1, max: 200 }), date: pattern(DATE, false), time: pattern(TIME) });

const EmailA = obj({ type: oneOf(['email'] as const, false), reply_to: num({ min: 1, int: true, optional: true }), to: str({ optional: true, max: 200 }), subject: str({ optional: true, max: 300 }), body: str({ min: 1, max: 8000 }) });

export type AssistantAction =
  | { type: 'task'; title: string; date: string; time?: string; minutes?: number; priority?: 'low' | 'medium' | 'high'; goal?: string; steps?: string[] }
  | { type: 'note'; title: string; lines: string[] }
  | { type: 'goal'; title: string; level: (typeof ACTION_LEVELS)[number]; parent?: string; due_date?: string; description?: string; target_value?: number; unit?: string }
  | { type: 'habit'; title: string; time?: string; daily_count?: number; minutes?: number; goal?: string }
  | { type: 'done'; task: string }
  | { type: 'move'; task: string; date: string; time?: string }
  // never applied with the rest: it leaves only by its own send button
  | { type: 'email'; reply_to?: number; to?: string; subject?: string; body: string };

const SCHEMAS: Record<AssistantAction['type'], any> = { task: TaskA, note: NoteA, goal: GoalA, habit: HabitA, done: DoneA, move: MoveA, email: EmailA };

/** Splits a reply into its prose and its valid actions; a malformed action is dropped, not guessed at. */
export function parseAssistant(reply: string): { text: string; actions: AssistantAction[]; dropped: number } {
  const m = reply.match(/```(?:actions|json)\s*([\s\S]*?)```/i);
  if (!m) return { text: reply.trim(), actions: [], dropped: 0 };
  const text = (reply.slice(0, m.index) + reply.slice((m.index ?? 0) + m[0].length)).trim();
  let raw: unknown;
  try {
    raw = JSON.parse(m[1]);
  } catch {
    return { text, actions: [], dropped: 1 };
  }
  const list = Array.isArray(raw) ? raw : Array.isArray((raw as any)?.actions) ? (raw as any).actions : [];
  const actions: AssistantAction[] = [];
  let dropped = 0;
  for (const a of list.slice(0, 40)) {
    const schema = SCHEMAS[String(a?.type ?? '').toLowerCase() as AssistantAction['type']];
    const r = schema ? validate(schema, a) : null;
    if (r?.ok) actions.push(r.value as AssistantAction);
    else dropped++;
  }
  return { text, actions, dropped };
}

/** The rules the model gets on top of the coach's role and the person's data. */
export const ACTION_RULES = (todayISO: string) => `
You can also ACT inside the app. When the person asks you to plan, schedule, write notes, set goals or habits,
or reorganise their day/week, answer briefly in prose and then append exactly one fenced block:
\`\`\`actions
[ ...objects... ]
\`\`\`
Allowed objects (dates YYYY-MM-DD, times HH:MM 24h, today is ${todayISO}):
- {"type":"task","title","date","time"?,"minutes"?,"priority"?:"low|medium|high","goal"?:"exact goal title (existing, or one created in this same block)","steps"?:["sub-step",...]}
- {"type":"note","title","lines":["# heading","- bullet","[] todo","plain text",...]}  (a page in Pages)
- {"type":"goal","title","level":"life|ten_years|three_years|one_year|three_months|one_month|one_week","parent"?:"exact title of a goal one level up (existing, or created earlier in this block)","due_date"?,"description"?,"target_value"?,"unit"?}
- {"type":"habit","title","time"?,"daily_count"?,"minutes"?,"goal"?:"exact existing goal title"}
- {"type":"done","task":"exact existing pending task title"}
- {"type":"move","task":"exact existing pending task title","date","time"?}
Goal planning in chat: when the person talks about a goal, first make sure you understand it (what success
looks like, deadline, weekly hours available, current level). If something essential is missing ask at most 2
short questions and emit no block yet. Once clear, decompose it top-down into a goal tree (e.g. one_year →
three_months → one_month → one_week goals, each a measurable outcome with a due_date), then schedule the first
1–2 weeks as concrete timed tasks linked to the weekly goals, within their stated free time, plus supporting
habits and one note summarising the plan (why, milestones, schedule, risks). Later weeks are planned later.
Rules: concrete, specific titles (a verb and an object), never generic ones; respect the person's free time and
existing timed tasks; at most 12 tasks per day; link tasks to goals by exact title when they serve one; a goal's
parent must be exactly one level above it. The app shows the actions for approval, so do not claim they are done.
Omit the block entirely when no change is asked for. Reply in the person's language.`;

/** Note lines → page blocks, using the same Markdown-ish markers as the block editor. */
export function noteBlocks(lines: string[]) {
  return lines.map((l) => {
    const s = l.trim();
    if (/^###\s/.test(s)) return { type: 'h3' as const, text: s.slice(4) };
    if (/^##\s/.test(s)) return { type: 'h2' as const, text: s.slice(3) };
    if (/^#\s/.test(s)) return { type: 'h1' as const, text: s.slice(2) };
    if (/^\[\s?[xX]?\]\s/.test(s)) return { type: 'todo' as const, text: s.replace(/^\[\s?[xX]?\]\s/, ''), checked: /^\[[xX]\]/.test(s) };
    if (/^[-*•]\s/.test(s)) return { type: 'bullet' as const, text: s.slice(2) };
    if (/^\d+[.)]\s/.test(s)) return { type: 'number' as const, text: s.replace(/^\d+[.)]\s/, '') };
    if (/^>\s/.test(s)) return { type: 'quote' as const, text: s.slice(2) };
    if (s === '---') return { type: 'divider' as const, text: '' };
    return { type: 'text' as const, text: s };
  });
}

/** Loose title match: case, spacing and Arabic letter variants do not matter. */
export const sameTitle = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return n(a) === n(b);
};
