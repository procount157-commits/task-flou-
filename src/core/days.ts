import { habitScheduled, logDone, pct } from './habits';
import { lastDays, today } from '../lib/dates';
import type { DailyTask, Habit, HabitLog, PomodoroSession } from '../lib/types';

const top = (tasks: DailyTask[]) => tasks.filter((t) => !t.parent_id);

export const focusMinutes = (x: PomodoroSession) => (x.focus_minutes ?? 0) * Math.max(1, x.sessions_completed ?? 1);

// One row per day for the daily graphs: tasks done of planned, habits done of due, minutes of focus,
// and a 0–100 score that averages whichever of the three the day actually had.
export function daySeries(tasks: DailyTask[], habits: Habit[], logs: HabitLog[], sessions: PomodoroSession[], days: number, end = today(), focusGoal = 60) {
  const all = top(tasks);
  const active = habits.filter((h) => h.is_active !== false);
  const logOf = new Map(logs.map((l) => [`${l.habit_id}|${l.date}`, l]));
  return lastDays(days, end).map((d) => {
    const on = all.filter((t) => t.date === d);
    const tasksDone = on.filter((t) => t.completed).length;
    const due = active.filter((h) => habitScheduled(h, d));
    const habitsDone = due.filter((h) => logDone(h, logOf.get(`${h.id}|${d}`))).length;
    const focus = sessions.filter((x) => x.date === d).reduce((n, x) => n + focusMinutes(x), 0);
    const parts = [on.length ? tasksDone / on.length : null, due.length ? habitsDone / due.length : null, focus ? Math.min(1, focus / focusGoal) : null].filter((v): v is number => v !== null);
    return {
      date: d, label: d.slice(8), tasksDone, tasksTotal: on.length, habitsDone, habitsDue: due.length, focus,
      taskRate: pct(tasksDone, on.length), habitRate: pct(habitsDone, due.length),
      score: parts.length ? Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100) : 0,
    };
  });
}
