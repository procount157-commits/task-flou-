import { test } from 'node:test';
import assert from 'node:assert/strict';

// @ts-ignore plain ESM server file
import { toPrompt } from '../server/claude-local.mjs';

test('system lines become the system prompt, a single question goes as is', () => {
  const r = toPrompt([{ role: 'system', content: 'S1' }, { role: 'system', content: 'S2' }, { role: 'user', content: 'Q' }]);
  assert.equal(r.system, 'S1\n\nS2');
  assert.equal(r.prompt, 'Q');
});

test('a conversation is replayed as a transcript ending on the assistant turn', () => {
  const r = toPrompt([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }]);
  assert.equal(r.prompt, 'User: a\n\nAssistant: b\n\nUser: c\n\nAssistant:');
});
