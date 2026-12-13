import assert from 'node:assert/strict';
import test from 'node:test';
import { PUZZLE_KINDS, alarmRules, makePuzzle, nextKind, slideMove, slideSolved, type Level } from '../src/core/puzzles';
import { excerpt, isWritten, memories, monthStats, promptOf, searchEntries, sortThoughts, streak, wordsIn } from '../src/core/journal';

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const each = (run: (level: Level, rng: () => number) => void) => {
  for (let seed = 1; seed <= 300; seed++) for (const level of [1, 2, 3] as Level[]) run(level, seeded(seed));
};

test('number puzzles offer four different answers with the right one among them', () => {
  for (const kind of ['math', 'series'] as const)
    each((level, rng) => {
      const p = makePuzzle(kind, level, rng);
      if (p.kind !== 'math' && p.kind !== 'series') throw new Error('kind');
      assert.equal(new Set(p.choices).size, 4);
      assert.ok(p.choices.includes(p.answer));
      assert.ok(Number.isInteger(p.answer));
    });
});

test('the sliding board starts unsolved and can be walked back to solved', () => {
  each((level, rng) => {
    const p = makePuzzle('slide', level, rng);
    if (p.kind !== 'slide') throw new Error('kind');
    assert.ok(!slideSolved(p.tiles));
    assert.deepEqual([...p.tiles].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    // an even permutation parity with the gap's distance home is exactly the solvable half of the boards
    const flat = p.tiles.filter((x) => x);
    let inversions = 0;
    for (let i = 0; i < flat.length; i++) for (let j = i + 1; j < flat.length; j++) if (flat[i] > flat[j]) inversions++;
    assert.equal(inversions % 2, 0);
  });
  assert.deepEqual(slideMove([1, 2, 3, 4, 5, 6, 7, 0, 8], 8, 3), [1, 2, 3, 4, 5, 6, 7, 8, 0]);
  const still = [1, 2, 3, 4, 5, 6, 7, 8, 0];
  assert.equal(slideMove(still, 0, 3), still);
  // the tile across the row edge is not a neighbour
  const edge = [1, 2, 3, 0, 4, 5, 6, 7, 8];
  assert.equal(slideMove(edge, 2, 3), edge);
});

test('words come scrambled with all their letters, and the other boards are well formed', () => {
  each((level, rng) => {
    const w = makePuzzle('word', level, rng);
    if (w.kind === 'word') {
      assert.notEqual(w.letters.map((l) => l.ch).join(''), w.word);
      assert.deepEqual(w.letters.map((l) => l.ch).sort(), [...w.word].sort());
    }
    const m = makePuzzle('memory', level, rng);
    if (m.kind === 'memory') assert.ok(new Set(m.lit).size === 3 + level && m.lit.every((i) => i < m.size ** 2));
    const o = makePuzzle('order', level, rng);
    if (o.kind === 'order') assert.deepEqual([...o.cells].sort((a, b) => a - b), o.cells.map((_, i) => i + 1));
    const x = makePuzzle('odd', level, rng);
    if (x.kind === 'odd') assert.ok(x.odd < x.size ** 2);
    const s = makePuzzle('simon', level, rng);
    if (s.kind === 'simon') assert.ok(s.seq.length === 3 + level && s.seq.every((i) => i >= 0 && i < 4));
  });
});

test('alarms saved before the puzzles keep their old challenge', () => {
  assert.deepEqual(alarmRules({ challenge: 'math' }), { walk: false, kinds: ['math'], rounds: 3, level: 2 });
  assert.deepEqual(alarmRules({ challenge: 'steps' }), { walk: true, kinds: [], rounds: 0, level: 2 });
  assert.deepEqual(alarmRules({ challenge: 'puzzles' }).kinds, PUZZLE_KINDS);
  assert.equal(alarmRules({ challenge: 'both', rounds: 99 }).rounds, 8);
  const rng = seeded(5);
  for (let i = 0; i < 50; i++) assert.notEqual(nextKind(PUZZLE_KINDS, 'slide', rng), 'slide');
  assert.equal(nextKind(['word'], 'word', rng), 'word');
});

test('streak counts back from today and forgives a day still open', () => {
  const e = (date: string) => ({ date, content: 'x' });
  assert.equal(streak([e('2026-12-11'), e('2026-12-12')], '2026-12-13'), 2);
  assert.equal(streak([e('2026-12-11'), e('2026-12-12'), e('2026-12-13')], '2026-12-13'), 3);
  assert.equal(streak([e('2026-12-11')], '2026-12-13'), 0);
  assert.equal(streak([e('2027-01-01'), e('2026-12-31')], '2027-01-01'), 2);
  // an empty record is not a written day
  assert.equal(streak([{ date: '2026-12-13' }], '2026-12-13'), 0);
});

test('memories reach back a week, a month and years, across January', () => {
  const es = ['2025-01-10', '2024-01-10', '2025-12-10', '2026-01-03'].map((date) => ({ date, wins: 'w' }));
  assert.deepEqual(memories(es, '2026-01-10').map((m) => `${m.kind}${m.years}`), ['year1', 'year2', 'month0', 'week0']);
});

test('search folds Arabic letters and filters by mood; month numbers add up', () => {
  const es = [
    { date: '2026-12-01', mood: 'good' as const, content: 'زرت المكتبة اليوم' },
    { date: '2026-12-02', mood: 'bad' as const, thoughts: [{ id: 'a', time: '10:00', text: 'تعب شديد' }] },
    { date: '2026-12-03' },
  ];
  assert.deepEqual(searchEntries(es, 'مكتبه').map((e) => e.date), ['2026-12-01']);
  assert.deepEqual(searchEntries(es, '', 'bad').map((e) => e.date), ['2026-12-02']);
  assert.deepEqual(searchEntries(es, '').map((e) => e.date), ['2026-12-02', '2026-12-01']);
  const s = monthStats(es, '2026-12');
  assert.deepEqual([s.days, s.words, s.thoughts, s.average], [2, 5, 1, 2]);
  assert.equal(excerpt(es[1]), 'تعب شديد');
  assert.ok(!isWritten(es[2]) && wordsIn(es[2]) === 0);
});

test('thoughts keep the order of the day and the prompt holds for the day', () => {
  const t = (id: string, time: string) => ({ id, time, text: id });
  assert.deepEqual(sortThoughts([t('b', '09:00'), t('c', '09:00'), t('a', '08:00')]).map((x) => x.id), ['a', 'b', 'c']);
  const bank = ['1', '2', '3', '4', '5'];
  assert.equal(promptOf(bank, '2026-12-13'), promptOf(bank, '2026-12-13'));
  assert.notEqual(promptOf(bank, '2026-12-13'), promptOf(bank, '2026-12-14'));
  assert.equal(promptOf([], '2026-12-13'), '');
});
