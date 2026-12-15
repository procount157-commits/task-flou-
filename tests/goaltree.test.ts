import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildTree, focusList, health, issues, levelForDue, parentChoices, rollup, type TreeData } from '../src/core/goaltree';
import { noteBlocks, parseAssistant, sameTitle } from '../src/core/assistant';
import type { DailyTask, Goal, Habit, HabitLog } from '../src/lib/types';

const T = '2026-12-15';
const base = { created_date: '2026-12-01T00:00:00Z', updated_date: '2026-12-01T00:00:00Z', created_by_id: 'me' };
const goal = (id: string, p: Partial<Goal>): Goal => ({ ...base, id, title: id, level: 'one_month', status: 'in_progress', ...p });
const task = (id: string, p: Partial<DailyTask>): DailyTask => ({ ...base, id, title: id, date: T, ...p }) as DailyTask;
const data = (goals: Goal[], tasks: DailyTask[] = [], habits: Habit[] = [], logs: HabitLog[] = []): TreeData => ({ goals, tasks, habits, logs, today: T });

test('the deadline decides the level', () => {
  assert.equal(levelForDue('2026-12-20', T), 'one_week');
  assert.equal(levelForDue('2027-01-10', T), 'one_month');
  assert.equal(levelForDue('2027-03-01', T), 'three_months');
  assert.equal(levelForDue('2027-11-01', T), 'one_year');
  assert.equal(levelForDue('2029-06-01', T), 'three_years');
});

test('a parent may be any level above, never itself or a descendant', () => {
  const y = goal('y', { level: 'one_year' });
  const q = goal('q', { level: 'three_months', parent_id: 'y' });
  const m = goal('m', { level: 'one_month', parent_id: 'q' });
  assert.deepEqual(parentChoices('one_week', [y, q, m]).map((g) => g.id), ['m', 'q', 'y']);
  assert.deepEqual(parentChoices('three_months', [y, q, m], 'q').map((g) => g.id), ['y']);
});

test('progress is weighted: a heavy sub-goal and long tasks count more', () => {
  const p = goal('p', { level: 'three_months' });
  const a = goal('a', { parent_id: 'p', weight: 3, status: 'completed' });
  const b = goal('b', { parent_id: 'p', weight: 1 });
  assert.equal(rollup(p, data([p, a, b])), 75);
  const g = goal('g', {});
  const tasks = [task('long', { goal_id: 'g', minutes: 90, completed: true }), task('short', { goal_id: 'g', minutes: 30 })];
  assert.equal(rollup(g, data([g], tasks)), 75);
});

test('a linked habit moves its goal by its 30-day consistency', () => {
  const g = goal('g', {});
  const h = { ...base, id: 'h', title: 'read', goal_id: 'g', start_date: '2026-12-06' } as Habit;
  const logs = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'].map((d, i) => ({ ...base, id: `l${i}`, habit_id: 'h', date: d, completed: true }) as HabitLog);
  assert.equal(rollup(g, data([g], [], [h], logs)), 50); // 5 of 10 days
});

test('a measured goal follows its number', () => {
  assert.equal(rollup(goal('g', { target_value: 200, current_value: 50 }), data([])), 25);
});

test('health compares progress with the time spent', () => {
  const g = goal('g', { start_date: '2026-12-01', due_date: '2026-12-29' }); // half the time gone
  assert.equal(health(g, 50, T).status, 'on_track');
  assert.equal(health(g, 30, T).status, 'at_risk');
  assert.equal(health(g, 10, T).status, 'behind');
  assert.equal(health(goal('o', { due_date: '2026-12-01' }), 90, T).status, 'overdue');
  assert.equal(health(goal('n', {}), 0, T).status, 'no_deadline');
});

test('structure problems are found with their fix', () => {
  const y = goal('y', { level: 'one_year', due_date: '2027-12-01', target_value: 1 });
  const orphan = goal('orphan', { level: 'one_week', due_date: '2026-12-20' });
  const late = goal('late', { level: 'three_months', parent_id: 'y', due_date: '2028-01-01' });
  const wrong = goal('wrong', { level: 'one_year', parent_id: 'y', due_date: '2026-12-22' });
  const kinds = issues(data([y, orphan, late, wrong])).map((i) => `${i.goal.id}:${i.kind}${i.suggest ? `>${i.suggest}` : ''}`);
  assert.ok(kinds.includes('orphan:orphan'));
  assert.ok(kinds.includes('orphan:no_action'));
  assert.ok(kinds.includes('late:late_child'));
  assert.ok(kinds.includes('wrong:level_mismatch>one_week'));
  assert.ok(!kinds.some((k) => k.startsWith('y:')));
});

test('the tree nests children under live parents and lists what needs attention first', () => {
  const y = goal('y', { level: 'one_year', due_date: '2027-06-01' });
  const m = goal('m', { parent_id: 'y', due_date: '2026-12-10' });
  const lost = goal('lost', { parent_id: 'gone' });
  const tree = buildTree(data([y, m, lost]));
  assert.deepEqual(tree.map((n) => n.goal.id), ['y', 'lost']);
  assert.equal(tree[0].children[0].goal.id, 'm');
  assert.equal(focusList(data([y, m, lost]))[0].goal.id, 'm');
});

test('assistant replies split into prose and validated actions', () => {
  const reply = 'Here is your week.\n```actions\n[{"type":"goal","title":"Run 5 km","level":"one_month","due_date":"2027-01-15"},{"type":"task","title":"Run 2 km easy","date":"2026-12-16","time":"06:30","goal":"Run 5 km"},{"type":"task","title":"bad date","date":"tomorrow"},{"type":"note","title":"Plan","lines":["# Why","- health"]}]\n```';
  const r = parseAssistant(reply);
  assert.equal(r.text, 'Here is your week.');
  assert.deepEqual(r.actions.map((a) => a.type), ['goal', 'task', 'note']);
  assert.equal(r.dropped, 1);
  assert.deepEqual(parseAssistant('just talk').actions, []);
});

test('note lines become blocks and titles match loosely', () => {
  assert.deepEqual(noteBlocks(['# H', '- b', '[] t', '[x] d', '1. n', 'p']).map((b) => b.type), ['h1', 'bullet', 'todo', 'todo', 'number', 'text']);
  assert.ok(sameTitle('أنهي  القراءة!', 'انهي القراءه'));
});
