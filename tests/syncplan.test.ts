import { test } from 'node:test';
import assert from 'node:assert/strict';

import { docId, recordsToSend, settingsToSend, type CloudDoc } from '../src/core/syncplan';

const doc = (e: string, k: string, t: string, x = false): [string, CloudDoc] => [docId(e, k), { e, k, j: x ? null : '{}', t, x }];

test('records missing from the cloud or newer here are sent', () => {
  const remote = new Map([doc('Goal', 'a', '2026-01-02'), doc('Goal', 'b', '2026-01-05')]);
  const local = { Goal: [{ id: 'a', updated_date: '2026-01-03' }, { id: 'b', updated_date: '2026-01-04' }, { id: 'c', updated_date: '2026-01-01' }] };
  assert.deepEqual(recordsToSend(local, remote).map((x) => x.rec.id), ['a', 'c']);
});

test('a record deleted elsewhere is sent again only if it was edited after the deletion', () => {
  const remote = new Map([doc('Habit', 'h1', '2026-02-01', true), doc('Habit', 'h2', '2026-02-01', true)]);
  const local = { Habit: [{ id: 'h1', updated_date: '2026-01-30' }, { id: 'h2', updated_date: '2026-02-02' }] };
  assert.deepEqual(recordsToSend(local, remote).map((x) => x.rec.id), ['h2']);
});

test('settings the cloud already has are not overwritten on first link', () => {
  const remote = new Map([doc('kv', 'navbar', '2026-01-01')]);
  assert.deepEqual(settingsToSend({ navbar: ['a'], points: 5, lists: undefined }, remote).map(([k]) => k), ['points']);
});

test('ids with a slash still make a valid document id', () => {
  assert.equal(docId('kv', 'a/b'), 'kv~a_b');
});
