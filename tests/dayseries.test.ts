import assert from 'node:assert/strict';
import { test } from 'node:test';

import { daySeries } from '../src/core/days';

const base = { id: '', created_date: '', updated_date: '' } as any;

test('daySeries counts tasks, due habits and focus per day and averages a score', () => {
  const tasks = [
    { ...base, id: 'a', title: 'a', date: '2026-12-14', completed: true },
    { ...base, id: 'b', title: 'b', date: '2026-12-14', completed: false },
    { ...base, id: 'c', title: 'c', date: '2026-12-14', completed: true, parent_id: 'a' },
  ];
  const habits = [{ ...base, id: 'h', title: 'h', is_active: true }];
  const logs = [{ ...base, habit_id: 'h', date: '2026-12-14', completed: true }];
  const sessions = [{ ...base, date: '2026-12-14', focus_minutes: 25, sessions_completed: 2 }];
  const rows = daySeries(tasks, habits, logs, sessions, 2, '2026-12-14');
  assert.equal(rows.length, 2);
  const d = rows[1];
  assert.deepEqual([d.tasksDone, d.tasksTotal, d.habitsDone, d.habitsDue, d.focus], [1, 2, 1, 1, 50]);
  // (0.5 + 1 + 50/60) / 3
  assert.equal(d.score, 78);
  // the day before had a due habit, nothing else, and it was missed
  assert.deepEqual([rows[0].habitsDue, rows[0].score], [1, 0]);
});
