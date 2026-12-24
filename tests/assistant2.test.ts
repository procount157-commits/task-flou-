import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { type Chat, adopt, history, saveChat, titleOf } from '../src/core/chats';
import { parseMarkdown, plainText, spans, visiblePart } from '../src/core/markdown';

process.env.HAYATI_MEMORY = fs.mkdtempSync(path.join(os.tmpdir(), 'hayati-mem-'));
// @ts-ignore plain ESM server file
const mem = await import('../server/memory.mjs');
// @ts-ignore plain ESM server file
const agent = await import('../server/agent.mjs');
// @ts-ignore plain ESM server file
const { personal } = await import('../server/claude-local.mjs');

const u = (content: string) => ({ role: 'user' as const, content });
const a = (content: string) => ({ role: 'assistant' as const, content });

test('the old conversation is adopted once and never again', () => {
  const first = adopt(null, [u('مرحبا'), a('أهلاً')], '2026-12-24');
  assert.equal(first.length, 1);
  assert.equal(first[0].title, 'مرحبا');
  assert.deepEqual(adopt([], [u('مرحبا')], 'x'), []);
  assert.ok(titleOf([u('ط'.repeat(90))]).length <= 49);
});

test('saving moves a chat to the top and drops the oldest only when storage is full', () => {
  const mk = (id: string): Chat => ({ id, title: id, at: '', messages: [u('x'.repeat(100))] });
  const l = saveChat([mk('a'), mk('b')], { ...mk('b'), title: 'new' });
  assert.deepEqual(l.map((x) => x.title), ['new', 'a']);
  assert.deepEqual(saveChat(l, mk('c'), 350).map((x) => x.id), ['c', 'b']);
  assert.equal(saveChat([], mk('huge'), 10).length, 1);
});

test('history keeps the newest part, starts on the person, and tells what was applied', () => {
  const h = history([u('1'.repeat(50)), a('2'.repeat(50)), u('3'), { ...a('خطة'), actions: [{ type: 'done', task: 'م' }], applied: [true] }, u('5')], 60);
  assert.equal(h[0].content, '3');
  assert.match(h[1].content, /done "م" applied/);
  assert.equal(history([u('x'.repeat(999))], 10).length, 1);
});

test('markdown: headings, nested lists, tables, code, links', () => {
  const b = parseMarkdown('## عنوان\nنص **مهم** و`كود`\n- أ\n  - ب\n1) ج\n\n| أ | ب |\n|---|---|\n| 1 | **2** |\n\n```\nx | y\n```\n---');
  assert.deepEqual(b.map((x) => x.type), ['h', 'p', 'li', 'li', 'li', 'table', 'code', 'hr']);
  assert.equal((b[3] as any).depth, 1);
  assert.equal((b[4] as any).mark, '1.');
  assert.equal((b[5] as any).rows[1][1][0].bold, true);
  assert.deepEqual(spans('[م](https://a.ae/x) https://b.ae.').map((s) => s.href), ['https://a.ae/x', undefined, 'https://b.ae', undefined]);
  assert.equal(spans('2 * 3 * 4').length, 1);
  assert.deepEqual(spans('[x](javascript:alert) [y](#)').filter((s) => s.text.trim()), [{ text: 'x' }, { text: 'y' }]);
});

test('machine blocks never flash on the screen, whole or half arrived', () => {
  assert.equal(visiblePart('خطة\n```actions\n[{"type"'), 'خطة');
  assert.equal(visiblePart('خطة\n```act'), 'خطة');
  assert.equal(visiblePart('خطة\n```memory\n[]\n```'), 'خطة');
  assert.equal(plainText('## أ\n- **ب** [ج](https://a.ae)'), 'أ\nب ج');
});

test('memory: learns, does not repeat, forgets by id, and only its own files can be named', () => {
  const r = mem.learn('تمام\n```memory\n[{"text":"يحب الشاي","project":"shop"}]\n```');
  assert.equal(r.text, 'تمام');
  assert.deepEqual(r.remembered, ['يحب الشاي']);
  assert.equal(mem.learn('```memory\n[{"text":"يحب الشاي"}]\n```').remembered.length, 0);
  const id = mem.facts()[0].id;
  assert.equal(mem.learn(`x\n\`\`\`memory\n[{"forget":"${id}"},{"forget":"nope"}]\n\`\`\``).forgotten, 1);
  assert.equal(mem.facts().length, 0);
  for (const bad of ['../x', 'projects/../me', '/etc/hosts', 'facts', 'projects/', 'projects/A b']) assert.equal(mem.memoryFile(bad), null);
  mem.saveFile('projects/shop', '---\ntitle: متجر: ورد\nstatus: نشط\nsummary: موقع\n---\n## ما هو');
  assert.equal(mem.projects()[0].title, 'متجر: ورد');
  assert.match(mem.memoryPrompt(), /shop: متجر/);
});

test('a broken facts file is set aside, not overwritten', () => {
  const dir = process.env.HAYATI_MEMORY!;
  fs.writeFileSync(path.join(dir, 'facts.json'), '{oops');
  mem.addFacts([{ text: 'جديد' }]);
  assert.equal(mem.facts().length, 1);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('facts.broken-')));
});

test('the agent gets reading tools only, and secrets are denied everywhere', () => {
  const args: string[] = agent.agentArgs({ system: 's', model: 'sonnet', effort: 'low', web: true, dirs: ['/p'] });
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Glob,Grep,WebSearch');
  assert.ok(args.includes('--restricted'));
  const deny = JSON.parse(args[args.indexOf('--settings') + 1]).permissions.deny;
  for (const r of ['Read(//**/.env*)', 'Read(//**/*.pem)', 'Read(//**/whatsapp-session/**)']) assert.ok(deny.includes(r));
  assert.ok(!args.join(' ').match(/\b(Bash|Edit|Write|WebFetch)\b/));
});

test('personal routes answer only this machine and the app itself', () => {
  assert.ok(personal('http://localhost:8092', 'localhost:4317'));
  assert.ok(personal(undefined, '127.0.0.1:4317'));
  assert.ok(!personal('http://localhost:5173', 'localhost:4317'));
  assert.ok(!personal(undefined, 'evil.com:4317'));
});

// @ts-ignore plain ESM server file
const mail = await import('../server/mail.mjs');

test('messages are decoded: parts, encodings, Arabic charsets, attachments', () => {
  const b64 = Buffer.from('مرحبا').toString('base64');
  const raw = `Subject: x\r\nContent-Type: multipart/mixed;\r\n boundary="A"\r\n\r\n--A\r\nContent-Type: multipart/alternative; boundary=B\r\n\r\n--B\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>no</p>\r\n--B\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64}\r\n--B--\r\n--A\r\nContent-Type: application/pdf; name="a.pdf"\r\n\r\nxx\r\n--A--`;
  const m = mail.mime(raw);
  assert.equal(m.text, 'مرحبا');
  assert.deepEqual(m.files, ['a.pdf']);
  assert.equal(mail.mime('Content-Type: text/plain; charset=windows-1256\nContent-Transfer-Encoding: quoted-printable\n\n=E3=D1=CD=C8=C7').text, 'مرحبا');
  assert.equal(mail.htmlText('<style>x</style><p>a&nbsp;b</p><div>c &amp;lt;</div>'), 'a b\nc &lt;');
});

test('an e-mail needs a real address and text; it is parsed as an action', async () => {
  const { parseAssistant } = await import('../src/core/assistant');
  assert.throws(() => mail.envelope({ to: 'a@b.ae, c@d.ae', body: 'x' }));
  assert.throws(() => mail.envelope({ to: 'a@b.ae', body: '  ' }));
  assert.equal(mail.envelope({ to: 'a@b.ae', subject: 'x\nBcc: z@z.ae', body: 'y' }).subject, 'x Bcc: z@z.ae');
  assert.equal(parseAssistant('ok\n```actions\n[{"type":"email","reply_to":12,"body":"نعم"},{"type":"email","to":"a@b.ae"}]\n```').actions.length, 1);
});
