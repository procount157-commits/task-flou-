#!/usr/bin/env node
// The assistant's own tools, spoken over MCP on standard input/output. Everything here only reads.
import readline from 'node:readline';

import { folders } from './agent.mjs';
import { calendar, projectsLive } from './live.mjs';
import { listMail, mailAccounts, readMail, reason } from './mail.mjs';

const int = { type: 'integer' };
const str = { type: 'string' };
const TOOLS = {
  projects_live: { description: 'The real state of every project repository right now: branch, last commits with times, commits not pushed. Give name (part of its folder name) for one project: more commits, and how many files are not committed.', props: { name: str }, run: (a) => projectsLive(folders(), a.name) },
  mail_list: { description: "The person's e-mail, newest first, with the accounts connected and when each last received something. days (default 7, 0 = all), unread, query (subject or sender).", props: { days: int, unread: { type: 'boolean' }, query: str, limit: int }, run: (a) => ({ accounts: mailAccounts(), messages: listMail(a) }) },
  mail_read: { description: 'One e-mail in full, by its id.', props: { id: int }, required: ['id'], run: (a) => readMail(a.id) },
  calendar: { description: "The person's calendar on this Mac. from (YYYY-MM-DD, default today), days (default 7).", props: { from: str, days: int }, run: calendar },
};
const reply = (id, body) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...body })}\n`);

readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  if (m.method === 'initialize') return reply(m.id, { result: { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'hayati', version: '1' } } });
  if (m.method === 'ping') return reply(m.id, { result: {} });
  if (m.method === 'tools/list') return reply(m.id, { result: { tools: Object.entries(TOOLS).map(([name, x]) => ({ name, description: x.description, inputSchema: { type: 'object', properties: x.props, required: x.required ?? [] }, annotations: { readOnlyHint: true } })) } });
  if (m.method === 'tools/call') {
    try {
      const out = await TOOLS[m.params.name].run(m.params.arguments ?? {});
      return reply(m.id, { result: { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }] } });
    } catch (e) {
      return reply(m.id, { result: { isError: true, content: [{ type: 'text', text: reason(e) === 'ACCESS' ? 'macOS blocks this: the Hayati server has no Full Disk Access. Tell the person in one line that mail and calendar await that permission; the content is unknown, not empty.' : reason(e) }] } });
    }
  }
  reply(m.id, { error: { code: -32601, message: 'unknown method' } });
});
