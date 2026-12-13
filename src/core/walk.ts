// Counting real steps from the accelerometer, sample by sample. Walking is a run of moderate jolts at a
// steady pace; shaking the phone in bed is fast and violent, and neither its speed nor its force passes.
export const STEP_METRES = 0.65;
export const GOAL_METRES = 10;

export type WalkState = { steps: number; run: number; last: number; armed: boolean; smooth: number; shaking: boolean };
export const walkStart = (): WalkState => ({ steps: 0, run: 0, last: 0, armed: true, smooth: 1, shaking: false });

const UP = 1.13; // a step lifts the smoothed reading past this…
const DOWN = 1.04; // …and it must settle back under this before another can count
const HARD = 2.3; // no walker jolts the phone this much
const FASTEST = 300; // ms between steps
const SLOWEST = 1500;
const WARMUP = 3; // steps in rhythm before any is believed

/** The state after one reading of total acceleration `g` (1 = at rest) at time `now` in ms. */
export function walkSample(s: WalkState, g: number, now: number): WalkState {
  // violence wipes the rhythm: walking has to start again
  if (g > HARD) return { ...s, run: 0, armed: false, smooth: 1, last: now, shaking: true };
  const smooth = s.smooth * 0.5 + g * 0.5;
  if (!s.armed) return { ...s, smooth, armed: smooth < DOWN };
  if (smooth < UP) return { ...s, smooth };
  const gap = now - s.last;
  const next = { ...s, smooth, armed: false, last: now };
  if (gap < FASTEST) return { ...next, run: 0, shaking: true };
  const run = gap > SLOWEST ? 1 : s.run + 1;
  // the first steps of a walk are held back, then credited together once the rhythm is there
  const gained = run < WARMUP ? 0 : run === WARMUP ? WARMUP : 1;
  return { ...next, run, steps: s.steps + gained, shaking: gained ? false : s.shaking };
}

export const metresWalked = (s: WalkState) => Math.min(GOAL_METRES, s.steps * STEP_METRES);
export const walkDone = (s: WalkState) => s.steps * STEP_METRES >= GOAL_METRES;
