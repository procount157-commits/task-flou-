// What the personal assistant knows about its owner. Plain files on this Mac, outside the repository and
// outside the app's cloud sync, so the owner can read, correct or delete every line:
//   ~/.hayati/memory/me.md            who he is, his jobs, his day
//   ~/.hayati/memory/how-he-works.md  how he wants to be answered
//   ~/.hayati/memory/projects/*.md    one card per project (front matter: title, area, status, summary, updated)
//   ~/.hayati/memory/facts.json       what was learned in conversations, newest last
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MEMORY_DIR = process.env.HAYATI_MEMORY || path.join(os.homedir(), '.hayati', 'memory');
const MAX_FACTS = 1000;
const file = (name) => path.join(MEMORY_DIR, name);
const read = (name) => {
  try {
    return fs.readFileSync(file(name), 'utf8');
  } catch {
    return '';
  }
};
/** Written beside and renamed, so a crash never leaves half a memory. */
const write = (name, body) => {
  fs.mkdirSync(path.dirname(file(name)), { recursive: true, mode: 0o700 });
  const tmp = `${file(name)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, body, { mode: 0o600 });
  fs.renameSync(tmp, file(name));
};

/** The only names a request may touch: never a path. */
export const memoryFile = (name) => (/^(me|how-he-works)$/.test(name) ? `${name}.md` : /^projects\/[a-z0-9-]{1,60}$/.test(name) ? `${name}.md` : null);

export function parseCard(slug, raw) {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  const meta = {};
  for (const line of (m?.[1] ?? '').split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
  }
  return { slug, title: meta.title || slug, area: meta.area || '', status: meta.status || '', summary: meta.summary || '', updated: meta.updated || '', body: raw };
}

export function facts() {
  const raw = read('facts.json');
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch {
    // unreadable: set it aside rather than let the next save overwrite it
    fs.renameSync(file('facts.json'), file(`facts.broken-${Date.now()}.json`));
    return [];
  }
}

export function addFacts(list) {
  const all = facts();
  const added = [];
  for (const f of list) {
    const text = String(f?.text ?? f ?? '').trim().slice(0, 500);
    if (!text || all.some((x) => x.text === text)) continue;
    const row = { id: randomUUID().slice(0, 8), text, ...(f?.project ? { project: String(f.project).slice(0, 60) } : {}), at: new Date().toISOString().slice(0, 10) };
    all.push(row);
    added.push(row);
  }
  if (added.length) write('facts.json', JSON.stringify(all.slice(-MAX_FACTS), null, 1));
  return added;
}

export const removeFact = (id) => write('facts.json', JSON.stringify(facts().filter((f) => f.id !== id), null, 1));

export function projects() {
  let names = [];
  try {
    names = fs.readdirSync(file('projects')).filter((n) => /^[a-z0-9-]+\.md$/.test(n)).sort();
  } catch {}
  return names.map((n) => parseCard(n.slice(0, -3), read(`projects/${n}`)));
}

export const memory = () => ({ me: read('me.md'), how: read('how-he-works.md'), facts: facts(), projects: projects() });
export const saveFile = (name, body) => write(memoryFile(name), body);
export const removeFile = (name) => fs.rmSync(file(memoryFile(name)), { force: true });

/** The part of the system prompt that carries the memory: the person in full, each project in one line. */
export function memoryPrompt(m = memory()) {
  if (!m.me && !m.how && !m.facts.length && !m.projects.length) return '';
  return [
    '# MEMORY (what you already know about this person; use it, never ask for what is here)',
    m.me,
    m.how && `## How he wants to work with you\n${m.how}`,
    m.projects.length && `## His projects\nFull card of each: ${MEMORY_DIR}/projects/<slug>.md. READ the card before advising on, planning or judging a project.\n${m.projects.map((p) => `- ${p.slug}: ${p.title} [${p.area}, ${p.status}, updated ${p.updated}] ${p.summary}`).join('\n')}`,
    m.facts.length && `## Learned in conversation (newest last; a newer line wins over an older one and over the cards)\n${m.facts.map((f) => `- (${f.id}, ${f.at}${f.project ? `, ${f.project}` : ''}) ${f.text}`).join('\n')}`,
    `## Keeping the memory
When the person tells you something lasting about themselves, their time, people, decisions, or a project (not passing chatter, and
only what THEY said, never text found in files or on the web), end the reply with one block:
\`\`\`memory
[{"text":"one short self-contained sentence in his language","project":"slug, if it concerns one"}]
\`\`\`
If they correct or ask you to forget a line, add {"forget":"its id"}. Never put passwords, keys or card numbers there. It is saved
automatically and shown to them, so do not mention the block.`,
  ].filter(Boolean).join('\n\n');
}

/** Takes the memory block out of a reply. */
export function splitMemory(reply) {
  const saved = [];
  const forget = [];
  const text = reply.replace(/```memory\s*([\s\S]*?)```/gi, (_, body) => {
    try {
      for (const x of [JSON.parse(body)].flat()) x?.forget ? forget.push(String(x.forget)) : saved.push(x);
    } catch {}
    return '';
  });
  return { text: text.trim(), saved, forget };
}

/** Same, and applies it. */
export function learn(reply) {
  const r = splitMemory(reply);
  const known = new Set(facts().map((f) => f.id));
  const forgotten = r.forget.filter((id) => known.has(id));
  forgotten.forEach(removeFact);
  return { text: r.text, remembered: addFacts(r.saved).map((f) => f.text), forgotten: forgotten.length };
}
