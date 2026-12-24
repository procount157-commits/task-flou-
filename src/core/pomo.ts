// The pomodoro engine, apart from React so it can be tested: rounds of focus, a short break between them,
// a long break every few rounds, and the numbers the focus screen shows (today, the goal, the streak, the week).

export type Phase = 'focus' | 'break';
export type Session = {
  taskId?: string;
  taskTitle: string;
  subTasks: string[];
  step: number;
  phase: Phase;
  endsAt: number;
  paused: boolean;
  remainingMs: number;
  focusMin: number;
  breakMin: number;
  sessionsCompleted: number;
  cyclesCompleted: number;
  focusedMs: number;
  startedAt: number;
  // added later, so older saved sessions may lack them
  rounds?: number;
  longBreakMin?: number;
  longEvery?: number;
  curBreakMin?: number;
  autoFocus?: boolean;
  distractions?: number;
  /** waiting for the person to start the next round (when rounds do not start on their own) */
  held?: boolean;
};

export type PomoSettings = {
  focusMin: number;
  breakMin: number;
  sound: string;
  volume: number;
  lockPhone?: boolean;
  longBreakMin?: number;
  longEvery?: number;
  rounds?: number;
  dailyGoalMin?: number;
  autoFocus?: boolean;
};

export const POMO_DEFAULTS: Required<Omit<PomoSettings, 'lockPhone'>> & { lockPhone?: boolean } = {
  focusMin: 25, breakMin: 5, sound: 'none', volume: 0.5, longBreakMin: 15, longEvery: 4, rounds: 4, dailyGoalMin: 120, autoFocus: true,
};

export const PRESETS = [
  { key: 'classic', focusMin: 25, breakMin: 5, longBreakMin: 15 },
  { key: 'long', focusMin: 50, breakMin: 10, longBreakMin: 20 },
  { key: 'deep', focusMin: 90, breakMin: 20, longBreakMin: 30 },
] as const;

export const withDefaults = (s: Partial<PomoSettings> | undefined): typeof POMO_DEFAULTS => ({ ...POMO_DEFAULTS, ...(s ?? {}) });

/** How many focus rounds this session runs: one per step when it has steps, otherwise the setting. */
export const roundsOf = (s: Session) => Math.max(1, s.subTasks.length || s.rounds || 1);

export const phaseMs = (s: Session, phase = s.phase) => (phase === 'focus' ? s.focusMin : (s.curBreakMin ?? s.breakMin)) * 60000;

/** The session with the focus phase that is running now counted as done (all of it, or the part lived so far). */
export function closeFocus(s: Session, at: number, countFull: boolean): Session {
  if (s.phase !== 'focus') return s;
  const left = s.paused ? s.remainingMs : Math.max(0, s.endsAt - at);
  const lived = countFull ? phaseMs(s) : Math.max(0, phaseMs(s) - left);
  return { ...s, sessionsCompleted: s.sessionsCompleted + 1, focusedMs: s.focusedMs + lived };
}

/** Whether the break after this many finished rounds is the long one. */
export const isLongBreak = (done: number, every: number | undefined) => !!every && every > 0 && done > 0 && done % every === 0;

// Moves one phase forward as of `at`; null means the whole session is finished (the caller records closeFocus(s)).
export function advance(s: Session, at: number, countFull: boolean): Session | null {
  if (s.phase === 'focus') {
    const closed = closeFocus(s, at, countFull);
    if (closed.sessionsCompleted >= roundsOf(s)) return null;
    const long = isLongBreak(closed.sessionsCompleted, s.longEvery);
    const len = long && s.longBreakMin ? s.longBreakMin : s.breakMin;
    return { ...closed, phase: 'break', curBreakMin: len, endsAt: at + len * 60000, paused: false, held: false };
  }
  const step = Math.min(s.step + 1, Math.max(0, s.subTasks.length - 1));
  const next: Session = { ...s, phase: 'focus', step, endsAt: at + s.focusMin * 60000, cyclesCompleted: s.cyclesCompleted + 1, paused: false, held: false };
  // rounds that wait for the person: the next focus sits ready, full length, until they press start
  return s.autoFocus === false ? { ...next, paused: true, held: true, remainingMs: s.focusMin * 60000 } : next;
}

/** Every phase whose wall-clock end has already passed, stepped through; `done` is the finished session when it ended. */
export function catchUp(s: Session, now: number): { s: Session | null; done: Session | null; changed: boolean } {
  let cur: Session = s;
  let changed = false;
  while (!cur.paused && now >= cur.endsAt) {
    const next = advance(cur, cur.endsAt, true);
    changed = true;
    if (!next) return { s: null, done: closeFocus(cur, cur.endsAt, true), changed };
    cur = next;
  }
  return { s: cur, done: null, changed };
}

// ---- the numbers on the focus screen ----

export type Log = { date: string; focus_minutes?: number; task_title?: string; task_id?: string; distractions?: number; start_time?: string; end_time?: string };

export const minutesOn = (logs: Log[], day: string) => logs.reduce((n, x) => n + (x.date === day ? (x.focus_minutes ?? 0) : 0), 0);

const shift = (day: string, by: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + by);
  return d.toISOString().slice(0, 10);
};

/** Days in a row, ending today (or yesterday, while today is still open), that met the daily goal. */
export function streak(logs: Log[], today: string, goalMin: number): number {
  const goal = Math.max(1, goalMin);
  let day = minutesOn(logs, today) >= goal ? today : shift(today, -1);
  let n = 0;
  while (minutesOn(logs, day) >= goal) {
    n++;
    day = shift(day, -1);
  }
  return n;
}

/** Focus minutes for each of the last `days` days, oldest first. */
export const lastDays = (logs: Log[], today: string, days = 7) =>
  Array.from({ length: days }, (_, i) => {
    const d = shift(today, i - days + 1);
    return { date: d, minutes: minutesOn(logs, d) };
  });

/** Where the focus went over the last `days` days: tasks by minutes, most first. */
export function byTask(logs: Log[], today: string, days = 7, top = 5) {
  const from = shift(today, -days + 1);
  const m = new Map<string, number>();
  for (const x of logs) if (x.date >= from && x.date <= today && x.task_title) m.set(x.task_title, (m.get(x.task_title) ?? 0) + (x.focus_minutes ?? 0));
  return [...m.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, top).map(([title, minutes]) => ({ title, minutes }));
}

/** Minutes already given to one task, all time (matched by id, or by title for older logs). */
export const taskMinutes = (logs: Log[], id: string, title: string) =>
  logs.reduce((n, x) => n + ((x.task_id ? x.task_id === id : x.task_title === title) ? (x.focus_minutes ?? 0) : 0), 0);
