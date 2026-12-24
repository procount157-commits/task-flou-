// The personal assistant's side of the bridge: Claude Code with a small set of read-only tools (search the
// web, read the project folders the owner listed), answering as a stream so the app can show what it is doing.
//
// The folders are the owner's choice and live outside the repository, in ~/.hayati/assistant.json:
//   { "folders": ["/path/to/projects", …] }
// No list means it reads its own memory folder only. It can never write, run commands or open web pages by address.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MEMORY_DIR, learn } from './memory.mjs';

const HOME_DIR = path.join(os.homedir(), '.hayati');
const CONFIG = process.env.HAYATI_CONFIG || path.join(HOME_DIR, 'assistant.json');
const TOOLS_FILE = fileURLToPath(new URL('./tools.mjs', import.meta.url));
const TIMEOUT_MS = 15 * 60_000;

/** What stays closed even inside an allowed folder: keys, passwords, sessions, databases and dumps. */
export const SECRET_FILES = [
  '.env*', '*.pem', '*.key', '*.p12', '*.p8', '*.pfx', '*.jks', '*.keystore', '*.pw', '*.kdbx', '.npmrc', '.netrc', '.pgpass',
  'id_rsa*', 'id_ed25519*', '*credential*', '*Credential*', '*secret*', '*Secret*', '*password*', '*KEYS*', '*LOGINS*', '*service-account*',
  '*.sqlite*', '*.db', '*.dump', '*.sql.gz', '*.bak',
];
const SECRET_DIRS = ['whatsapp-session', '.ssh', '.aws', 'secrets', 'backups', 'uploads', 'filestore', '.git/config'];

// Written for the whole disk, not per folder: folder names here hold brackets and spaces that a rule could misread.
export const denyRules = () => [...SECRET_FILES.map((p) => `Read(//**/${p})`), ...SECRET_DIRS.map((p) => (p === '.git/config' ? `Read(//**/${p})` : `Read(//**/${p}/**)`))];

/** The folders that exist right now, by their real paths (the external disk may be unplugged). */
export function folders() {
  try {
    const list = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).folders;
    return (Array.isArray(list) ? list : []).flatMap((f) => {
      try {
        const real = fs.realpathSync(String(f));
        return real !== '/' && real !== os.homedir() && fs.statSync(real).isDirectory() ? [real] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

export function agentArgs({ system, model, effort, web, dirs }) {
  const tools = [...(dirs.length ? ['Read', 'Glob', 'Grep'] : []), ...(web ? ['WebSearch'] : [])];
  const settings = { permissions: { allow: ['mcp__hayati', ...(web ? ['WebSearch'] : [])], deny: denyRules() } };
  return [
    '-p', '--restricted', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--permission-prompts', 'none',
    '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--mcp-config', JSON.stringify({ mcpServers: { hayati: { command: process.execPath, args: ['--no-warnings', TOOLS_FILE] } } }),
    '--tools', tools.join(','), '--settings', JSON.stringify(settings), '--model', model, '--effort', effort,
    '--system-prompt', system, ...(dirs.length ? ['--add-dir', ...dirs] : []),
  ];
}

/** One line of the CLI's stream → the events the app understands. */
export function toEvents(d) {
  if (d.type === 'stream_event') {
    const e = d.event;
    if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') return [{ t: 'delta', text: e.delta.text }];
    return [];
  }
  if (d.type === 'assistant')
    return (d.message?.content ?? []).filter((b) => b.type === 'tool_use').map((b) => {
      const i = b.input ?? {};
      const where = i.file_path || i.path || '';
      return { t: 'tool', name: b.name.replace('mcp__hayati__', ''), detail: String(i.query || i.name || (where ? where.split('/').slice(-2).join('/') : '') || i.pattern || '').slice(0, 120) };
    });
  if (d.type === 'result') {
    const text = String(d.result ?? '').trim();
    if (d.is_error || !text) return [{ t: 'error', error: text.slice(0, 400) || String(d.subtype || 'empty reply') }];
    // the model that wrote the most, not a small helper the CLI may have used on the way
    const models = Object.entries(d.modelUsage ?? {}).sort((a, b) => (b[1].outputTokens ?? 0) - (a[1].outputTokens ?? 0));
    return [{ t: 'done', text, model: models[0]?.[0], ms: d.duration_ms }];
  }
  return [];
}

/** Runs one answer; `emit` gets the events. Returns a function that stops it. */
export function runAgent({ bin, env, prompt, onEnd, emit, ...o }) {
  const cwd = path.join(HOME_DIR, 'empty');
  fs.mkdirSync(cwd, { recursive: true });
  const child = spawn(bin, agentArgs({ ...o, dirs: [...(fs.existsSync(MEMORY_DIR) ? [fs.realpathSync(MEMORY_DIR)] : []), ...(o.files ? folders() : [])] }), { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '';
  let err = '';
  let ended = false;
  const finish = (event) => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    if (event) emit(event);
    onEnd();
  };
  const timer = setTimeout(() => (child.kill('SIGTERM'), finish({ t: 'error', error: 'Claude took too long' })), TIMEOUT_MS);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      let d;
      try { d = JSON.parse(line); } catch { continue; }
      for (const e of toEvents(d)) {
        if (e.t === 'done') finish({ ...e, ...learn(e.text) });
        else if (e.t === 'error') finish(e);
        else if (!ended) emit(e);
      }
    }
  });
  child.stderr.on('data', (d) => (err += d));
  child.on('error', (e) => finish({ t: 'error', error: `cannot start ${bin}: ${e.message}` }));
  child.on('close', () => finish({ t: 'error', error: err.trim().slice(0, 400) || 'no reply from claude' }));
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  return () => (child.kill('SIGTERM'), finish(null));
}
