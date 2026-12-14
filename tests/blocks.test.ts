import { test } from 'node:test';
import assert from 'node:assert/strict';

import { backspace, block, filterTypes, fromPlain, numberOf, shortcut, slashQuery, splitAt, toPlain, type BlockType } from '../src/core/blocks';

test('markdown at the start of a line picks the block kind', () => {
  assert.equal(shortcut('# '), 'h1');
  assert.equal(shortcut('## '), 'h2');
  assert.equal(shortcut('- '), 'bullet');
  assert.equal(shortcut('[] '), 'todo');
  assert.equal(shortcut('> '), 'toggle');
  assert.equal(shortcut('---'), 'divider');
  assert.equal(shortcut('hello'), null);
});

test('enter splits a block and lists continue as the same kind', () => {
  const a = { ...block('bullet', ''), id: 'a' };
  const r = splitAt([a], 'a', 'milk\neggs')!;
  assert.equal(r.blocks.length, 2);
  assert.equal(r.blocks[0].text, 'milk');
  assert.equal(r.blocks[1].type, 'bullet');
  assert.equal(r.blocks[1].text, 'eggs');
  assert.equal(r.focus, r.blocks[1].id);
  const h = { ...block('h1', ''), id: 'h' };
  assert.equal(splitAt([h], 'h', 'Title\n')!.blocks[1].type, 'text');
});

test('enter on an empty list item ends the list', () => {
  const a = { ...block('todo', ''), id: 'a' };
  const r = splitAt([a], 'a', '\n')!;
  assert.equal(r.blocks.length, 1);
  assert.equal(r.blocks[0].type, 'text');
});

test('backspace on empty: styled becomes text, then the line goes', () => {
  const x = { ...block('text', 'x'), id: 'x' };
  const y = { ...block('bullet', ''), id: 'y' };
  const one = backspace([x, y], 'y');
  assert.equal(one.blocks[1].type, 'text');
  const two = backspace(one.blocks, 'y');
  assert.equal(two.blocks.length, 1);
  assert.equal(two.focus, 'x');
});

test('slash menu filters by name in either language', () => {
  const names = { text: 'نص', h1: 'عنوان 1', h2: 'عنوان 2', h3: 'عنوان 3', bullet: 'قائمة نقطية', number: 'قائمة مرقمة', todo: 'مهمة', toggle: 'قائمة قابلة للطي', quote: 'اقتباس', callout: 'تنبيه', divider: 'فاصل' } as Record<BlockType, string>;
  assert.equal(slashQuery('/عنو'), 'عنو');
  assert.equal(slashQuery('hi'), null);
  assert.deepEqual(filterTypes('عنو', names), ['h1', 'h2', 'h3']);
  assert.deepEqual(filterTypes('todo', names), ['todo']);
});

test('numbering restarts after a break and plain text round-trips', () => {
  const bs = fromPlain('# Plan\n1. a\n2. b\ntext\n1. c\n[x] done\n> More\n  hidden line');
  assert.deepEqual(bs.map((b) => b.type), ['h1', 'number', 'number', 'text', 'number', 'todo', 'toggle']);
  assert.equal(numberOf(bs, 2), 2);
  assert.equal(numberOf(bs, 4), 1);
  assert.equal(bs[5].checked, true);
  assert.equal(bs[6].children![0].text, 'hidden line');
  assert.match(toPlain(bs), /^# Plan\n1\. a\n2\. b/);
});
