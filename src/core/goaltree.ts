// The goal pyramid as one connected tree: weighted progress that rolls up from tasks, habits and
// sub-goals; a health verdict that compares progress with the time already spent; and the structural
// problems (orphans, goals with no action, children due after their parent, a level that does not fit
// the deadline). Pure: no storage, so tests and every screen read the same numbers.
import type { DailyTask, Goal, GoalLevel, Habit, HabitLog } from '../lib/types';
import { habitScheduled, logDone } from './habits';

export const LEVEL_ORDER: GoalLevel[] = ['life', 'ten_years', 'three_years', 'one_year', 'three_months', 'one_month', 'one_week'];
const rank = (l: GoalLevel) => LEVEL_ORDER.indexOf(l);
const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n)));
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** The level a deadline implies: a goal due in three weeks is a month goal, whatever tab it was made in. */
export function levelForDue(due: string, today: string): GoalLevel {
  const d = daysBetween(today, due);
  if (d <= 10) return 'one_week';
  if (d <= 45) return 'one_month';
  if (d <= 120) return 'three_months';
  if (d <= 500) return 'one_year';
  if (d <= 1500) return 'three_years';
  if (d <= 4500) return 'ten_years';
  return 'life';
}

/** Any goal above may be a parent (a week goal can serve a year goal directly); the nearest levels first. */
export function parentChoices(level: GoalLevel, goals: Goal[], selfId?: string): Goal[] {
  const banned = selfId ? subtreeIds(selfId, goals) : new Set<string>();
  return goals
    .filter((g) => rank(g.level) < rank(level) && !banned.has(g.id) && g.status !== 'cancelled')
    .sort((a, b) => rank(b.level) - rank(a.level) || a.title.localeCompare(b.title));
}

/** The next level down, for "add a sub-goal": the one the parent's deadline leaves room for. */
export function childLevelFor(parent: Goal): GoalLevel | undefined {
  return LEVEL_ORDER[rank(parent.level) + 1];
}

export function subtreeIds(id: string, goals: Goal[]): Set<string> {
  const ids = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const g of goals) if (g.parent_id && ids.has(g.parent_id) && !ids.has(g.id)) (ids.add(g.id), (grew = true));
  }
  return ids;
}

export type TreeData = { goals: Goal[]; tasks: DailyTask[]; habits: Habit[]; logs: HabitLog[]; today: string };

/** A habit's share of a goal: how often it was kept on its due days in the last 30 days. */
function habitRate(h: Habit, logs: HabitLog[], today: string) {
  const mine = new Map(logs.filter((l) => l.habit_id === h.id).map((l) => [l.date, l]));
  let due = 0;
  let done = 0;
  for (let i = 0; i < 30; i++) {
    const d = addDays(today, -i);
    if (h.start_date && d < h.start_date) break;
    if (!habitScheduled({ ...h, is_active: true }, d)) continue;
    due++;
    if (logDone(h, mine.get(d))) done++;
  }
  return due ? (done / due) * 100 : 0;
}

/**
 * Weighted progress. A measured goal follows its number; otherwise every part counts by its weight:
 * a sub-goal by its own weight (1–5, default 1), a task by its length (30 min = 1), a linked habit as 2
 * (by its 30-day consistency). A goal with no parts keeps its manual number.
 */
export function rollup(g: Goal, d: TreeData, depth = 0): number {
  if (g.status === 'completed') return 100;
  if (g.target_value && g.target_value > 0) return clamp(((g.current_value ?? 0) / g.target_value) * 100);
  let sum = 0;
  let weight = 0;
  if (depth < 10)
    for (const k of d.goals) {
      if (k.parent_id !== g.id || k.status === 'cancelled') continue;
      const w = k.weight ?? 1;
      sum += rollup(k, d, depth + 1) * w;
      weight += w;
    }
  for (const x of d.tasks) {
    if (x.goal_id !== g.id || x.parent_id) continue;
    const w = Math.max(0.5, (x.minutes ?? 30) / 30);
    sum += (x.completed ? 100 : 0) * w;
    weight += w;
  }
  for (const h of d.habits) {
    if (h.goal_id !== g.id || h.is_active === false) continue;
    sum += habitRate(h, d.logs, d.today) * 2;
    weight += 2;
  }
  return weight ? clamp(sum / weight) : clamp(g.progress ?? 0);
}

export type Health = 'done' | 'on_track' | 'at_risk' | 'behind' | 'overdue' | 'no_deadline';
/** Progress against the share of the goal's time already spent (start → due). */
export function health(g: Goal, progress: number, today: string): { status: Health; expected?: number } {
  if (g.status === 'completed' || progress >= 100) return { status: 'done' };
  if (!g.due_date) return { status: 'no_deadline' };
  if (today > g.due_date) return { status: 'overdue', expected: 100 };
  const start = g.start_date ?? g.created_date.slice(0, 10);
  const span = Math.max(1, daysBetween(start, g.due_date));
  const expected = clamp((daysBetween(start, today) / span) * 100);
  const gap = expected - progress;
  return { status: gap <= 10 ? 'on_track' : gap <= 25 ? 'at_risk' : 'behind', expected };
}

export type IssueKind = 'orphan' | 'no_action' | 'late_child' | 'level_mismatch' | 'overdue';
export type Issue = { goal: Goal; kind: IssueKind; suggest?: GoalLevel; parent?: Goal };

/** What is wrong with the structure, each with what would fix it. Completed and cancelled goals are left alone. */
export function issues(d: TreeData): Issue[] {
  const live = d.goals.filter((g) => g.status !== 'completed' && g.status !== 'cancelled');
  const byId = new Map(d.goals.map((g) => [g.id, g]));
  const out: Issue[] = [];
  for (const g of live) {
    const parent = g.parent_id ? byId.get(g.parent_id) : undefined;
    const kids = live.filter((k) => k.parent_id === g.id);
    const hasTasks = d.tasks.some((x) => x.goal_id === g.id);
    const hasHabits = d.habits.some((h) => h.goal_id === g.id && h.is_active !== false);
    if (g.level !== 'life' && !parent && live.some((p) => rank(p.level) < rank(g.level))) out.push({ goal: g, kind: 'orphan' });
    // a short-range goal with nothing under it is a wish, not a plan
    if (rank(g.level) >= rank('three_months') && !kids.length && !hasTasks && !hasHabits && !g.target_value) out.push({ goal: g, kind: 'no_action' });
    if (parent?.due_date && g.due_date && g.due_date > parent.due_date) out.push({ goal: g, kind: 'late_child', parent });
    if (g.due_date && g.due_date >= d.today) {
      const fit = levelForDue(g.due_date, d.today);
      if (Math.abs(rank(fit) - rank(g.level)) >= 2) out.push({ goal: g, kind: 'level_mismatch', suggest: fit });
    }
    if (g.due_date && g.due_date < d.today) out.push({ goal: g, kind: 'overdue' });
  }
  return out;
}

export type TreeNode = { goal: Goal; progress: number; health: ReturnType<typeof health>; children: TreeNode[]; tasks: number; tasksDone: number; habits: number };

/** The whole pyramid: roots are goals with no (live) parent; children by deadline, then priority. */
export function buildTree(d: TreeData): TreeNode[] {
  const live = d.goals.filter((g) => g.status !== 'cancelled');
  const ids = new Set(live.map((g) => g.id));
  const PR = { high: 0, medium: 1, low: 2 } as const;
  const order = (a: Goal, b: Goal) => rank(a.level) - rank(b.level) || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || PR[a.priority ?? 'medium'] - PR[b.priority ?? 'medium'];
  const node = (g: Goal, depth: number): TreeNode => {
    const progress = rollup(g, d);
    const mine = d.tasks.filter((x) => x.goal_id === g.id && !x.parent_id);
    return {
      goal: g, progress, health: health(g, progress, d.today), tasks: mine.length, tasksDone: mine.filter((x) => x.completed).length,
      habits: d.habits.filter((h) => h.goal_id === g.id && h.is_active !== false).length,
      children: depth > 10 ? [] : live.filter((k) => k.parent_id === g.id).sort(order).map((k) => node(k, depth + 1)),
    };
  };
  return live.filter((g) => !g.parent_id || !ids.has(g.parent_id)).sort(order).map((g) => node(g, 0));
}

/** The few goals that most need attention now: overdue and behind first, high priority first, sooner first. */
export function focusList(d: TreeData, max = 3): { goal: Goal; progress: number; health: Health; expected?: number }[] {
  const SEV: Record<Health, number> = { overdue: 0, behind: 1, at_risk: 2, on_track: 9, no_deadline: 9, done: 9 };
  const PR = { high: 0, medium: 1, low: 2 } as const;
  return d.goals
    .filter((g) => g.status !== 'completed' && g.status !== 'cancelled')
    .map((g) => {
      const progress = rollup(g, d);
      const h = health(g, progress, d.today);
      return { goal: g, progress, health: h.status, expected: h.expected };
    })
    .filter((x) => SEV[x.health] < 9)
    .sort((a, b) => SEV[a.health] - SEV[b.health] || PR[a.goal.priority ?? 'medium'] - PR[b.goal.priority ?? 'medium'] || (a.goal.due_date ?? '').localeCompare(b.goal.due_date ?? ''))
    .slice(0, max);
}
