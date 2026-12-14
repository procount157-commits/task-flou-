// Pure habit and number rules, free of storage so tests and charts can use them directly.
import { weekday } from '../lib/dates';
import type { Habit, HabitLog } from '../lib/types';

export const habitScheduled = (h: Habit, date: string) =>
  h.is_active !== false &&
  (!h.start_date || date >= h.start_date) &&
  (!h.end_date || date <= h.end_date) &&
  (!h.repeat_days?.length || h.repeat_days.includes(weekday(date)));

export const logDone = (h: Habit, log?: HabitLog) => !!log && (log.completed || (log.count ?? 0) >= (h.daily_count || 1));

export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
