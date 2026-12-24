import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cardMeta, columns, dropPatch, dueCol, fmtMinutes, statusCol } from '../src/core/board';
import type { DailyTask, Goal } from '../src/lib/types';

const T = '2026-12-15';
const base = { created_date: '', updated_date: '', created_by_id: '' };
const task = (id: string, p: Partial<DailyTask> = {}): DailyTask => ({ ...base, id, title: id, date: T, ...p }) as DailyTask;
const ctx = { today: T, goals: [] as Goal[], lists: [] };

test('status columns follow the task status, with a work-in-progress limit', () => {
  const xs = [task('a'), task('b', { status: 'in_progress' }), task('c', { completed: true }), task('d', { status: 'blocked' })];
  const cols = columns(xs, 'status', ctx);
  assert.deepEqual(cols.map((c) => [c.key, c.tasks.map((x) => x.id).join()]), [['todo', 'a'], ['in_progress', 'b'], ['waiting', ''], ['blocked', 'd'], ['done', 'c']]);
  assert.equal(cols[1].limit, 3);
  assert.equal(statusCol(task('w', { status: 'waiting' })), 'waiting');
});

test('cards sort by priority then date, and minutes add up per column', () => {
  const xs = [task('low', { priority: 'low', minutes: 30 }), task('high', { priority: 'high', minutes: 45 }), task('soon', { priority: 'high', date: '2026-12-10' })];
  const [todo] = columns(xs, 'status', ctx);
  assert.deepEqual(todo.tasks.map((x) => x.id), ['soon', 'high', 'low']);
  assert.equal(todo.minutes, 75);
});

test('due columns: overdue only when there is one, deadline wins over the planned day', () => {
  assert.equal(dueCol(task('x', { date: '2026-12-14' }), T), 'overdue');
  assert.equal(dueCol(task('x', { date: T, due_date: '2026-12-16' }), T), 'tomorrow');
  assert.equal(dueCol(task('x', { date: '' }), T), 'none');
  assert.ok(!columns([task('a')], 'due', ctx).some((c) => c.key === 'overdue'));
});

test('dropping a card sets the field the column stands for', () => {
  assert.deepEqual(dropPatch(task('a'), 'status', 'in_progress', T), { patch: { status: 'in_progress' }, reopen: false });
  assert.deepEqual(dropPatch(task('a'), 'status', 'done', T), { patch: { status: 'completed' }, complete: true });
  assert.equal(dropPatch(task('a', { completed: true }), 'status', 'done', T), null);
  assert.equal(dropPatch(task('a', { completed: true }), 'status', 'todo', T)!.reopen, true);
  assert.deepEqual(dropPatch(task('a'), 'priority', 'high', T)!.patch, { priority: 'high' });
  assert.deepEqual(dropPatch(task('a'), 'due', 'tomorrow', T)!.patch, { date: '2026-12-16' });
  assert.deepEqual(dropPatch(task('a', { due_date: T }), 'due', 'later', T)!.patch, { due_date: '2026-12-22' });
  assert.deepEqual(dropPatch(task('a'), 'goal', 'g:g1', T)!.patch, { goal_id: 'g1' });
  assert.deepEqual(dropPatch(task('a'), 'list', 'l:none', T)!.patch, { list_id: undefined });
  assert.equal(dropPatch(task('a'), 'due', 'overdue', T), null);
});

test('a card knows its sub-task progress, urgency and blockers', () => {
  const dep = task('dep');
  const x = task('x', { date: '2026-12-14', dependencies: ['dep'] });
  const m = cardMeta(x, [task('s1', { completed: true }), task('s2')], [dep, x], T);
  assert.deepEqual([m.subsDone, m.subs, m.tone, m.blocked], [1, 2, 'overdue', true]);
  assert.equal(fmtMinutes(95), '1h 35m');
});
