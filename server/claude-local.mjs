#!/usr/bin/env node
// Hayati ⇄ Claude, on this Mac. The web app sends its AI requests here, and each one is answered by the
// Claude Code CLI (`claude -p`), so it is billed to the owner's Claude subscription (the daily/weekly
// usage of Pro/Max) instead of an API key. No dependencies: `node server/claude-local.mjs`.
//
//   PORT=4317           port to listen on
//   HOST=127.0.0.1      set 0.0.0.0 to let the phone on the same Wi-Fi reach it (TOKEN is then required)
//   TOKEN=...           shared secret the app sends as `Authorization: Bearer …`
//   CLAUDE_MODEL=sonnet model alias or id passed to the CLI
//   CLAUDE_BIN=claude   path to the CLI
import { spawn } from 'node:child_process';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { folders, runAgent } from './agent.mjs';
import { mailItem, reason, sendMail } from './mail.mjs';
import { addFacts, memory, memoryFile, memoryPrompt, removeFact, removeFile, saveFile } from './memory.mjs';

const PORT = Number(process.env.PORT || 4317);
const HOST = process.env.HOST || '127.0.0.1';
const TOKEN = process.env.TOKEN || '';
const MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = 180_000;
const MAX_BODY = 2_000_000;
const MAX_PARALLEL = 3;

if (HOST !== '127.0.0.1' && HOST !== 'localhost' && !TOKEN) {
  console.error('HOST is not local: set TOKEN=… so nobody else on the network can spend your Claude usage.');
  process.exit(1);
}

// A web page on any other site must not be able to spend the subscription: only the app's own origins
// (local dev, or ones listed in ORIGINS) get CORS, and a TOKEN, when set, is checked on every call.
const EXTRA_ORIGINS = (process.env.ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
const allowed = (origin) => {
  if (!origin) return true; // curl, the native app
  try {
    const u = new URL(origin);
    return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) || u.hostname.endsWith('.localhost') || EXTRA_ORIGINS.includes(origin);
  } catch {
    return false;
  }
};

// The memory and the project folders are personal: beyond the rule above, only the app's own ports may ask, and
// the address must be this machine's (another site can point its name at 127.0.0.1). A TOKEN replaces both.
const APP_PORTS = (process.env.APP_PORTS || '8092,8081').split(',').map((s) => s.trim());
export const personal = (origin, host = '') => {
  if (TOKEN) return true;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return false;
  return !origin || EXTRA_ORIGINS.includes(origin) || APP_PORTS.includes(new URL(origin).port);
};
async function readBody(req) {
  let raw = '';
  req.setEncoding('utf8');
  for await (const chunk of req) if ((raw += chunk).length > MAX_BODY) throw new Error('too large');
  return JSON.parse(raw || '{}');
}

// The CLI is started with a clean environment: variables left by another Claude session (an IDE, the
// desktop app) would make it use that session's short-lived login instead of the owner's own.
const cleanEnv = () => {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(CLAUDE|ANTHROPIC)/.test(k)) env[k] = v;
  return env;
};

let running = 0;
const waiting = [];
const slot = () => (running < MAX_PARALLEL ? Promise.resolve(running++) : new Promise((r) => waiting.push(r)).then(() => running++));
const release = () => {
  running--;
  waiting.shift()?.();
};

/** Flattens chat messages into one prompt; system lines become the CLI's system prompt. */
export function toPrompt(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns = messages.filter((m) => m.role !== 'system');
  const prompt = turns.length === 1
    ? turns[0].content
    : turns.map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`).join('\n\n') + '\n\nAssistant:';
  return { system: system || 'You are a helpful assistant inside the Hayati life-planning app.', prompt: prompt || system };
}

function runClaude(messages, model = MODEL) {
  const { system, prompt } = toPrompt(messages);
  return new Promise((resolve, reject) => {
    // no tools, no MCP, no saved session: a plain answer from the model
    const args = ['-p', '--output-format', 'json', '--model', model, '--tools', '', '--no-session-persistence', '--strict-mcp-config', '--system-prompt', system];
    const child = spawn(BIN, args, { env: cleanEnv(), cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => (child.kill('SIGTERM'), reject(new Error('Claude took too long'))), TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => (clearTimeout(timer), reject(new Error(`cannot start ${BIN}: ${e.message}`))));
    child.on('close', () => {
      clearTimeout(timer);
      let data;
      try {
        data = JSON.parse(out);
      } catch {
        return reject(new Error((err || out || 'no reply from claude').trim().slice(0, 400)));
      }
      if (data.is_error || !String(data.result ?? '').trim()) return reject(new Error(String(data.result || data.terminal_reason || 'empty reply').slice(0, 400)));
      resolve({ text: String(data.result).trim(), ms: data.duration_ms, model: Object.keys(data.modelUsage ?? {})[0] ?? model });
    });
    child.stdin.end(prompt);
  });
}

const send = (res, status, body, origin) => {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...(origin && allowed(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
  });
  res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (req.method === 'OPTIONS') {
    if (!allowed(origin)) return send(res, 403, { error: 'origin not allowed' });
    res.writeHead(204, {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '600',
      // Chrome asks before a public page talks to a local address
      'Access-Control-Allow-Private-Network': 'true',
      Vary: 'Origin',
    });
    return res.end();
  }
  if (!allowed(origin)) return send(res, 403, { error: 'origin not allowed' });
  if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { error: 'bad token' }, origin);

  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, service: 'hayati-claude', model: MODEL, busy: running, agent: true, folders: folders().map((f) => path.basename(f)) }, origin);

  if (['/agent', '/memory', '/mail'].includes(url.pathname) && !personal(origin, req.headers.host)) return send(res, 403, { error: 'not allowed from here' }, origin);
  if (url.pathname === '/mail') {
    try {
      // GET: who a reply will go to. POST: the person pressed send on this exact text.
      if (req.method === 'POST') return send(res, 200, await sendMail(await readBody(req)), origin);
      const m = mailItem(url.searchParams.get('id'));
      return send(res, m ? 200 : 404, m ? { to: m.address, from: m.from, subject: m.subject, date: m.date } : { error: 'no such message' }, origin);
    } catch (e) {
      return send(res, 400, { error: reason(e) }, origin);
    }
  }
  if (url.pathname === '/memory') {
    try {
      const name = url.searchParams.get('file') ?? '';
      const fact = url.searchParams.get('fact');
      if (req.method === 'POST') addFacts([(await readBody(req)).text]);
      else if (req.method === 'PUT' && memoryFile(name)) saveFile(name, String((await readBody(req)).body ?? ''));
      else if (req.method === 'DELETE' && fact) removeFact(fact);
      else if (req.method === 'DELETE' && memoryFile(name)) removeFile(name);
      else if (req.method !== 'GET') return send(res, 400, { error: 'bad request' }, origin);
      return send(res, 200, memory(), origin);
    } catch (e) {
      return send(res, 400, { error: e.message }, origin);
    }
  }

  if (req.method === 'POST' && (url.pathname === '/chat' || url.pathname === '/agent')) {
    let raw = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY) return send(res, 413, { error: 'too large' }, origin);
    }
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(res, 400, { error: 'bad json' }, origin);
    }
    const messages = Array.isArray(body.messages) ? body.messages.filter((m) => m && typeof m.content === 'string' && ['system', 'user', 'assistant'].includes(m.role)) : [];
    if (!messages.length) return send(res, 400, { error: 'messages required' }, origin);
    const model = typeof body.model === 'string' && /^[\w.\-[\]]{2,60}$/.test(body.model) ? body.model : MODEL;
    await slot();
    const started = Date.now();
    if (url.pathname === '/agent') {
      // the personal assistant: one JSON event per line, as they happen
      if (res.destroyed) return release();
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}) });
      const { system, prompt } = toPrompt(messages);
      const stop = runAgent({
        bin: BIN, env: cleanEnv(), prompt, system: `${system}\n\n${memoryPrompt()}`, model, web: body.web !== false, files: body.files !== false,
        effort: ['low', 'medium', 'high'].includes(body.effort) ? body.effort : 'medium',
        emit: (e) => {
          if (e.t === 'done') console.log(`✓ agent ${((Date.now() - started) / 1000).toFixed(1)}s ${e.model}`);
          if (e.t === 'error') console.error(`✗ agent ${e.error}`);
          res.write(JSON.stringify(e) + '\n');
        },
        onEnd: () => (release(), res.end()),
      });
      // the person pressed stop, or closed the page
      res.on('close', stop);
      return;
    }
    try {
      const r = await runClaude(messages, model);
      console.log(`✓ ${((Date.now() - started) / 1000).toFixed(1)}s ${r.model}`);
      send(res, 200, r, origin);
    } catch (e) {
      console.error(`✗ ${e.message}`);
      send(res, 502, { error: e.message }, origin);
    } finally {
      release();
    }
    return;
  }
  send(res, 404, { error: 'not found' }, origin);
});

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use — the server is probably already running (check http://${HOST}:${PORT}/health), or start on another port: PORT=4318 npm run claude`);
      process.exit(1);
    }
    throw e;
  });
  server.listen(PORT, HOST, () => console.log(`Hayati ⇄ Claude on http://${HOST}:${PORT} (model ${MODEL}${TOKEN ? ', token on' : ''})`));
}
