import { test } from 'node:test';
import assert from 'node:assert/strict';

import { advance, byTask, catchUp, closeFocus, isLongBreak, lastDays, minutesOn, roundsOf, streak, taskMinutes, type Session } from '../src/core/pomo';

const M = 60000;
const base = (o: Partial<Session> = {}): Session => ({
  taskTitle: 'x', subTasks: [], step: 0, phase: 'focus', endsAt: 25 * M, paused: false, remainingMs: 0, focusMin: 25, breakMin: 5,
  sessionsCompleted: 0, cyclesCompleted: 0, focusedMs: 0, startedAt: 0, rounds: 4, longBreakMin: 15, longEvery: 4, autoFocus: true, ...o,
});

test('rounds: steps win over the setting, and an old session runs one round', () => {
  assert.equal(roundsOf(base()), 4);
  assert.equal(roundsOf(base({ subTasks: ['a', 'b'] })), 2);
  assert.equal(roundsOf(base({ rounds: undefined })), 1);
});

test('focus → short break, and the long break every fourth round', () => {
  const b = advance(base(), 25 * M, true)!;
  assert.equal(b.phase, 'break');
  assert.equal(b.curBreakMin, 5);
  assert.equal(b.sessionsCompleted, 1);
  assert.equal(b.focusedMs, 25 * M);
  const third = advance(base({ sessionsCompleted: 3, rounds: 8 }), 0, true)!;
  assert.equal(third.curBreakMin, 15);
  assert.ok(isLongBreak(4, 4) && !isLongBreak(3, 4) && !isLongBreak(4, 0));
});

test('the last focus round ends the session with no break', () => {
  assert.equal(advance(base({ sessionsCompleted: 3 }), 0, true), null);
  const closed = closeFocus(base({ sessionsCompleted: 3 }), 0, true);
  assert.equal(closed.sessionsCompleted, 4);
});

test('a skipped focus counts only the time lived', () => {
  const b = advance(base({ endsAt: 25 * M }), 10 * M, false)!;
  assert.equal(b.focusedMs, 10 * M);
});

test('break → focus moves a step, or waits when rounds do not start on their own', () => {
  const brk = base({ phase: 'break', subTasks: ['a', 'b', 'c'], step: 0, endsAt: 5 * M });
  const f = advance(brk, 5 * M, true)!;
  assert.equal(f.phase, 'focus');
  assert.equal(f.step, 1);
  assert.equal(f.paused, false);
  const held = advance({ ...brk, autoFocus: false }, 5 * M, true)!;
  assert.equal(held.paused, true);
  assert.equal(held.held, true);
  assert.equal(held.remainingMs, 25 * M);
});

test('catching up runs through finished phases, stops at a waiting round, and finishes', () => {
  const r = catchUp(base({ rounds: 2 }), 31 * M);
  assert.equal(r.s!.phase, 'focus');
  assert.equal(r.s!.sessionsCompleted, 1);
  const waiting = catchUp(base({ rounds: 3, autoFocus: false }), 999 * M);
  assert.equal(waiting.s!.held, true);
  assert.equal(waiting.done, null);
  const done = catchUp(base({ rounds: 2 }), 999 * M);
  assert.equal(done.s, null);
  assert.equal(done.done!.sessionsCompleted, 2);
  assert.equal(done.done!.focusedMs, 50 * M);
});

const logs = [
  { date: '2026-12-16', focus_minutes: 50, task_title: 'A', task_id: 'a' },
  { date: '2026-12-16', focus_minutes: 25, task_title: 'B' },
  { date: '2026-12-15', focus_minutes: 130, task_title: 'A', task_id: 'a' },
  { date: '2026-12-14', focus_minutes: 120, task_title: 'B' },
  { date: '2026-12-12', focus_minutes: 200, task_title: 'C' },
];

test('daily minutes, the streak and the week', () => {
  assert.equal(minutesOn(logs, '2026-12-16'), 75);
  // today is still open (75 < 120), so the streak counts back from yesterday
  assert.equal(streak(logs, '2026-12-16', 120), 2);
  assert.equal(streak(logs, '2026-12-16', 60), 3);
  const w = lastDays(logs, '2026-12-16', 7);
  assert.equal(w.length, 7);
  assert.equal(w[6].date, '2026-12-16');
  assert.equal(w[6].minutes, 75);
  assert.equal(w[3].minutes, 0);
});

test('where the focus went, and minutes per task', () => {
  const top = byTask(logs, '2026-12-16', 3);
  assert.deepEqual(top.map((x) => x.title), ['A', 'B']);
  assert.equal(top[0].minutes, 180);
  assert.equal(taskMinutes(logs, 'a', 'A'), 180);
  assert.equal(taskMinutes(logs, 'b', 'B'), 145);
});
