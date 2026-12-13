import assert from 'node:assert/strict';
import test from 'node:test';
import { metresWalked, walkDone, walkSample, walkStart, type WalkState } from '../src/core/walk';

// a phone carried through `n` steps: one smooth jolt per step, sampled every 50 ms like the real sensor
const walk = (s: WalkState, n: number, pace: number, peak: number, t0 = 10_000) => {
  let t = t0;
  for (const end = t0 + n * pace; t < end; t += 50) s = walkSample(s, 1 + (peak - 1) * Math.max(0, Math.sin(((t - t0) / pace) * 2 * Math.PI)), t);
  return { s, t };
};

test('ten metres of ordinary walking finish, slow and brisk', () => {
  for (const [pace, peak] of [[480, 1.5], [600, 1.35], [750, 1.3], [1000, 1.35]]) {
    const { s } = walk(walkStart(), 18, pace, peak);
    assert.ok(walkDone(s), `pace ${pace}: ${s.steps} steps`);
    assert.ok(s.steps <= 18);
    assert.equal(metresWalked(s), 10);
  }
});

test('standing still, or a nudge now and then, gets nowhere', () => {
  assert.equal(walk(walkStart(), 40, 600, 1.02).s.steps, 0);
  let s = walkStart();
  for (let i = 0; i < 10; i++) s = walk(s, 1, 500, 1.5, 10_000 + i * 5000).s;
  assert.equal(s.steps, 0);
});

test('shaking in bed does not count, hard or fast', () => {
  const hard = walk(walkStart(), 60, 400, 3.2).s;
  assert.ok(hard.steps === 0 && hard.shaking);
  const fast = walk(walkStart(), 60, 200, 1.7).s;
  assert.equal(fast.steps, 0);
});

test('metres already walked survive a shake and a pause', () => {
  let r = walk(walkStart(), 8, 600, 1.4);
  const before = r.s.steps;
  assert.ok(before >= 6);
  r = walk(r.s, 6, 250, 3, r.t);
  assert.equal(r.s.steps, before);
  r = walk(r.s, 12, 600, 1.4, r.t + 4000);
  assert.ok(walkDone(r.s));
  assert.ok(!r.s.shaking);
});
