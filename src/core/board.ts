// The ClickUp-style board: columns by status, priority, due date, goal or list; what a card shows; and what
// a task becomes when it is dropped on a column. Pure, so the same rules are tested and used everywhere.
import type { DailyTask, Goal, TaskList } from '../lib/types';

export type BoardGroup = 'status' | 'priority' | 'due' | 'goal' | 'list';
export const BOARD_GROUPS: BoardGroup[] = ['status', 'priority', 'due', 'goal', 'list'];

export type Column = {
  key: string;
  /** an i18n key under t.board.cols, or a literal title (goals, lists) */
  label: { k: string } | { text: string };
  color: string;
  tasks: DailyTask[];
  minutes: number;
  /** how many cards the column should hold at most (work in progress); undefined = no limit */
  limit?: number;
  /** a drop here cannot set a meaningful value (e.g. "overdue") */
  noDrop?: boolean;
  /** no quick-add row (e.g. the done column) */
  noAdd?: boolean;
};

const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const PR = { high: 0, medium: 1, low: 2 } as const;
const due = (x: DailyTask) => (isDate(x.due_date) ? x.due_date! : isDate(x.date) ? x.date : '');

/** Inside a column: priority, then the soonest date, then the hand-set order, then the time of day. */
export const cardOrder = (a: DailyTask, b: DailyTask) =>
  Number(!!a.completed) - Number(!!b.completed) ||
  PR[a.priority ?? 'medium'] - PR[b.priority ?? 'medium'] ||
  (due(a) || '9999').localeCompare(due(b) || '9999') ||
  (a.order ?? 1e9) - (b.order ?? 1e9) ||
  (a.time ?? '99').localeCompare(b.time ?? '99');

export type StatusCol = 'todo' | 'in_progress' | 'waiting' | 'blocked' | 'done';
export function statusCol(x: DailyTask): StatusCol {
  if (x.completed || x.status === 'completed') return 'done';
  if (x.status === 'in_progress') return 'in_progress';
  if (x.status === 'waiting') return 'waiting';
  if (x.status === 'blocked') return 'blocked';
  return 'todo';
}

export type DueCol = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'none';
export function dueCol(x: DailyTask, today: string): DueCol {
  const d = due(x);
  if (!d) return 'none';
  if (d < today) return x.completed ? 'today' : 'overdue';
  if (d === today) return 'today';
  if (d === addDays(today, 1)) return 'tomorrow';
  if (d <= addDays(today, 6)) return 'week';
  return 'later';
}

const COLORS = {
  todo: '#8e8e93', in_progress: '#0a84ff', waiting: '#bf5af2', blocked: '#ff453a', done: '#30d158',
  high: '#ff453a', medium: '#ff9f0a', low: '#8e8e93', none: '#636366',
  overdue: '#ff453a', today: '#ff9f0a', tomorrow: '#0a84ff', week: '#5e5ce6', later: '#64d2ff',
};

export type BoardCtx = { today: string; goals: Goal[]; lists: TaskList[]; wip?: number };

export function columns(tasks: DailyTask[], by: BoardGroup, ctx: BoardCtx): Column[] {
  const col = (key: string, label: Column['label'], color: string, list: DailyTask[], extra: Partial<Column> = {}): Column => ({
    key, label, color, tasks: [...list].sort(cardOrder), minutes: list.filter((x) => !x.completed).reduce((n, x) => n + (x.minutes ?? 0), 0), ...extra,
  });
  if (by === 'status') {
    const keys: StatusCol[] = ['todo', 'in_progress', 'waiting', 'blocked', 'done'];
    return keys.map((k) => col(k, { k }, COLORS[k], tasks.filter((x) => statusCol(x) === k), k === 'in_progress' ? { limit: ctx.wip ?? 3 } : k === 'done' ? { noAdd: true } : {}));
  }
  const open = tasks.filter((x) => !x.completed);
  if (by === 'priority') return (['high', 'medium', 'low'] as const).map((k) => col(k, { k: `p_${k}` }, COLORS[k], open.filter((x) => (x.priority ?? 'medium') === k)));
  if (by === 'due') {
    const keys: DueCol[] = ['overdue', 'today', 'tomorrow', 'week', 'later', 'none'];
    return keys.map((k) => col(k, { k: `d_${k}` }, COLORS[k], open.filter((x) => dueCol(x, ctx.today) === k), k === 'overdue' ? { noDrop: true, noAdd: true } : {}))
      .filter((c) => c.key !== 'overdue' || c.tasks.length);
  }
  if (by === 'goal') {
    const used = new Set(open.map((x) => x.goal_id).filter(Boolean) as string[]);
    // the goals that have work here, plus the open week and month goals one may want to drop work on
    const shown = ctx.goals.filter((g) => used.has(g.id) || (g.status !== 'completed' && g.status !== 'cancelled' && (g.level === 'one_week' || g.level === 'one_month')));
    return [
      ...shown.map((g) => col(`g:${g.id}`, { text: g.title }, g.color ?? '#5e5ce6', open.filter((x) => x.goal_id === g.id))),
      col('g:none', { k: 'noGoal' }, COLORS.none, open.filter((x) => !x.goal_id || !shown.some((g) => g.id === x.goal_id))),
    ];
  }
  return [
    ...ctx.lists.map((l) => col(`l:${l.id}`, { text: l.name }, l.color, open.filter((x) => x.list_id === l.id))),
    col('l:none', { k: 'inbox' }, COLORS.none, open.filter((x) => !x.list_id || !ctx.lists.some((l) => l.id === x.list_id))),
  ];
}

/**
 * What changes when a task is dropped on (or added to) a column. `complete` asks the caller to finish the task
 * through its normal path (points, rewards, calendar); `reopen` to un-finish it first.
 */
export function dropPatch(x: DailyTask | null, by: BoardGroup, key: string, today: string): { patch: Partial<DailyTask>; complete?: boolean; reopen?: boolean } | null {
  const wasDone = !!x?.completed;
  if (by === 'status') {
    if (key === 'done') return wasDone ? null : { patch: { status: 'completed' }, complete: true };
    const status = key === 'todo' ? (isDate(x?.date ?? today) ? 'planned' : 'unscheduled') : (key as DailyTask['status']);
    return { patch: { status }, reopen: wasDone };
  }
  if (by === 'priority') return { patch: { priority: key as DailyTask['priority'] } };
  if (by === 'due') {
    const date = { today, tomorrow: addDays(today, 1), week: addDays(today, 2), later: addDays(today, 7), none: '' }[key as Exclude<DueCol, 'overdue'>];
    if (date === undefined) return null;
    // the board's date is the deadline when the task has one, the planned day otherwise
    return { patch: x?.due_date ? { due_date: date || undefined } : { date, ...(date ? {} : { time: undefined }) } };
  }
  if (by === 'goal') return { patch: { goal_id: key === 'g:none' ? undefined : key.slice(2) } };
  return { patch: { list_id: key === 'l:none' ? undefined : key.slice(2) } };
}

export type CardMeta = { subsDone: number; subs: number; tone: 'overdue' | 'today' | 'soon' | 'later' | 'none'; dueLabel: string; blocked: boolean };
/** What a card shows beyond its title: sub-task progress, how urgent the date is, and whether it waits on another task. */
export function cardMeta(x: DailyTask, subs: DailyTask[], all: DailyTask[], today: string): CardMeta {
  const d = due(x);
  const tone = !d ? 'none' : x.completed ? 'later' : d < today ? 'overdue' : d === today ? 'today' : d <= addDays(today, 2) ? 'soon' : 'later';
  const blocked = x.status === 'blocked' || !!x.dependencies?.some((id) => all.some((o) => o.id === id && !o.completed));
  return { subs: subs.length, subsDone: subs.filter((s) => s.completed).length, tone, dueLabel: d, blocked };
}

export const fmtMinutes = (m: number, h = 'h', mm = 'm') => (m >= 60 ? `${Math.floor(m / 60)}${h}${m % 60 ? ` ${m % 60}${mm}` : ''}` : `${m}${mm}`);
