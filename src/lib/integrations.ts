import Anthropic from '@anthropic-ai/sdk';
import { BreakdownSchema, SmartTaskSchema, cleanTitle, parseAI } from '@/core/schema';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as LegacyFS from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as Linking from 'expo-linking';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

import { AI_DEFAULTS } from './config';
import { kv } from './db';
import { logError } from './errlog';

export type AISettings = typeof AI_DEFAULTS;
// A blank field saved from Settings must not hide the value built into the app, or one press of Save
// on a key-free build would switch the AI off for good.
export const getAI = async (): Promise<AISettings> => {
  const saved = await kv.get<Partial<AISettings>>('ai', {});
  const out = { ...AI_DEFAULTS };
  for (const k of Object.keys(out) as (keyof AISettings)[]) if (typeof saved[k] === 'string' && saved[k]!.trim()) out[k] = saved[k]!.trim();
  return out;
};
export const setAI = (s: AISettings) => kv.set('ai', s);

export class NoKeyError extends Error {
  constructor() {
    super('NO_KEY');
  }
}

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

async function chat(baseUrl: string, apiKey: string, model: string, messages: Msg[], temperature: number) {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, temperature, messages }),
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  const text = String((await res.json()).choices?.[0]?.message?.content ?? '').trim();
  if (!text) throw new Error('empty AI reply');
  return text;
}

// Claude through the official SDK. The key is the owner's own, typed into Settings on their own device,
// so calling from the browser build is acceptable. System lines go to the top-level system field;
// temperature is not sent because current Claude models reject sampling parameters.
async function claudeChat(apiKey: string, model: string, messages: Msg[]) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 });
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
  const res = await client.beta.messages.create({
    model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium' },
    ...(system ? { system } : {}),
    messages: turns.length ? turns : [{ role: 'user', content: system }],
  } as any);
  if (res.stop_reason === 'refusal') throw new Error('claude refused');
  const text = res.content.map((b: any) => (b.type === 'text' ? b.text : '')).join('').trim();
  if (!text) throw new Error('empty AI reply');
  return text;
}

// Which model answered the last request, and through what: shown under the assistant's replies.
export type AIUsed = { via: 'local' | 'claude' | 'service'; model: string };
let lastUsed: AIUsed | null = null;
export const aiUsed = () => lastUsed;
/** 'claude-sonnet-5-5' → 'Claude Sonnet 5.5'; other ids lose their vendor prefix. */
export const modelName = (id: string) => {
  const m = id.match(/^claude-([a-z]+)-(\d+)(?:-(\d+))?/i);
  if (/^(opus|sonnet|haiku|fable)$/i.test(id)) return `Claude ${id[0].toUpperCase()}${id.slice(1).toLowerCase()}`;
  if (m) return `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] && m[3].length < 3 ? `.${m[3]}` : ''}`;
  return id.split('/').pop() || id;
};

// The local bridge: the Claude subscription through `claude -p` on the owner's Mac. Its health is checked
// once a minute so a closed bridge costs one quick failed request, not a slow timeout on every call.
let localSeen: { url: string; ok: boolean; at: number } | null = null;
const localHeaders = (token: string) => ({ 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) });
export async function localAlive(url: string, token = '', force = false): Promise<boolean> {
  if (!url) return false;
  if (!force && localSeen && localSeen.url === url && Date.now() - localSeen.at < 60_000) return localSeen.ok;
  let ok = false;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 1500);
    const res = await fetch(`${url.replace(/\/$/, '')}/health`, { headers: localHeaders(token), signal: ctl.signal });
    clearTimeout(timer);
    ok = res.ok && (await res.json()).service === 'hayati-claude';
  } catch {}
  localSeen = { url, ok, at: Date.now() };
  return ok;
}
export async function localChat(url: string, token: string, model: string, messages: Msg[]): Promise<string> {
  const res = await fetch(`${url.replace(/\/$/, '')}/chat`, { method: 'POST', headers: localHeaders(token), body: JSON.stringify({ messages, model: model || undefined }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String(data.error ?? res.status));
  lastUsed = { via: 'local', model: String(data.model || model) };
  return String(data.text ?? '').trim();
}

// The personal assistant (server/agent.mjs): the same bridge, but answering as a stream, with web search, the
// owner's project folders and a memory that lives on the Mac.
export type AgentEvent =
  | { t: 'delta'; text: string }
  | { t: 'tool'; name: string; detail: string }
  | { t: 'done'; text: string; model?: string; remembered?: string[]; forgotten?: number }
  | { t: 'error'; error: string };
export type AgentOptions = { messages: Msg[]; model?: string; effort?: 'low' | 'medium' | 'high'; web?: boolean; files?: boolean };
export async function agentChat(url: string, token: string, o: AgentOptions, onEvent: (e: AgentEvent) => void, signal: AbortSignal): Promise<void> {
  const res = await fetch(`${url.replace(/\/$/, '')}/agent`, { method: 'POST', headers: localHeaders(token), body: JSON.stringify(o), signal });
  if (!res.ok || !res.body) throw new Error(String((await res.json().catch(() => ({}))).error ?? res.status));
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let ended = false;
  for (;;) {
    const { done, value } = await reader.read();
    buf += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const e = JSON.parse(line) as AgentEvent;
      if (e.t === 'error') throw new Error(e.error);
      if (e.t === 'done') ended = true;
      onEvent(e);
    }
    if (done) break;
  }
  if (!ended) throw new Error('connection closed');
}

/** Who a reply will really go to, read from the message itself. */
export async function mailTarget(url: string, token: string, id: number): Promise<{ to: string; from: string; subject: string; date: string }> {
  const res = await fetch(`${url.replace(/\/$/, '')}/mail?id=${id}`, { headers: localHeaders(token) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String(data.error ?? res.status));
  return data;
}
/** Sends one e-mail through the Mac's Mail app. Called by the send button only. */
export async function mailSend(url: string, token: string, mail: { reply_to?: number; to?: string; subject?: string; body: string }): Promise<void> {
  const res = await fetch(`${url.replace(/\/$/, '')}/mail`, { method: 'POST', headers: localHeaders(token), body: JSON.stringify(mail) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.sent) throw new Error(String(data.error ?? res.status));
}

export type Fact = { id: string; text: string; project?: string; at: string };
export type ProjectCard = { slug: string; title: string; area: string; status: string; summary: string; updated: string; body: string };
export type Memory = { me: string; how: string; facts: Fact[]; projects: ProjectCard[] };
/** Reads the memory, or changes one thing in it; both give back the whole of it. */
export async function agentMemory(url: string, token: string, change?: { add: string } | { fact: string } | { file: string; body?: string }): Promise<Memory> {
  const q = !change || 'add' in change ? '' : 'fact' in change ? `?fact=${encodeURIComponent(change.fact)}` : `?file=${encodeURIComponent(change.file)}`;
  const method = !change ? 'GET' : 'add' in change ? 'POST' : 'fact' in change || change.body === undefined ? 'DELETE' : 'PUT';
  const body = change && 'add' in change ? { text: change.add } : change && 'file' in change && change.body !== undefined ? { body: change.body } : undefined;
  const res = await fetch(`${url.replace(/\/$/, '')}/memory${q}`, { method, headers: localHeaders(token), ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String(data.error ?? res.status));
  return data as Memory;
}

// Settings' test button: Claude alone, with no fallback, so a wrong key is reported as wrong.
export const testClaude = (key: string, model: string) => claudeChat(key, model || AI_DEFAULTS.claudeModel, [{ role: 'user', content: 'Reply with one short Arabic word: ok' }]);

type Route = { url: string; key: string; model: string };

// Every distinct way to reach a model, in order: the saved service, the built-in one, then the fallbacks.
// A saved key that has expired or been mistyped therefore never shuts the AI off while a built-in key works.
function routes(ai: AISettings, kind: 'main' | 'fallback'): Route[] {
  const list: Route[] = kind === 'main'
    ? [{ url: ai.baseUrl, key: ai.apiKey, model: ai.model }, { url: AI_DEFAULTS.baseUrl, key: AI_DEFAULTS.apiKey, model: AI_DEFAULTS.model }]
    : [{ url: ai.fallbackUrl, key: ai.fallbackKey, model: ai.fallbackModel }, { url: AI_DEFAULTS.fallbackUrl, key: AI_DEFAULTS.fallbackKey, model: AI_DEFAULTS.fallbackModel }];
  return list.filter((r, i) => r.key && list.findIndex((o) => o.key === r.key && o.url === r.url) === i);
}

// The same routes for native code that calls the AI on its own (the hourly notification).
export const aiRoutes = async () => {
  const ai = await getAI();
  return [...routes(ai, 'main'), ...routes(ai, 'fallback')];
};

// Chat completion against OpenAI-compatible endpoints: the main service first, the fallback if it fails.
export async function InvokeLLM(input: Msg[] | string, temperature = 0.6): Promise<string> {
  const ai = await getAI();
  const messages: Msg[] = typeof input === 'string' ? [{ role: 'user', content: input }] : input;
  const all = [...routes(ai, 'main'), ...routes(ai, 'fallback')];
  const local = await localAlive(ai.localUrl, ai.localToken);
  if (!all.length && !ai.claudeKey && !local) throw new NoKeyError();
  let first: unknown;
  if (local) {
    try {
      return await localChat(ai.localUrl, ai.localToken, ai.localModel, messages);
    } catch (e) {
      first = e;
      logError('ai:local', e);
    }
  }
  if (ai.claudeKey) {
    try {
      const out = await claudeChat(ai.claudeKey, ai.claudeModel || AI_DEFAULTS.claudeModel, messages);
      lastUsed = { via: 'claude', model: ai.claudeModel || AI_DEFAULTS.claudeModel };
      return out;
    } catch (e) {
      first = e;
      logError('ai:claude', e);
    }
  }
  for (const r of all) {
    try {
      const out = await chat(r.url, r.key, r.model, messages, temperature);
      lastUsed = { via: 'service', model: r.model };
      return out;
    } catch (e) {
      first ??= e;
      logError('ai', e);
    }
  }
  throw first;
}

// Asks for a JSON array of short strings and tolerates prose or code fences around it.
export async function llmList(prompt: string, lang: string): Promise<string[]> {
  const text = await InvokeLLM(
    `${prompt}\nReply ONLY with a JSON array of 3 to 5 short strings written in ${lang === 'ar' ? 'Arabic' : 'English'}. No other text.`,
    0.5,
  );
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) throw new Error('bad AI reply');
  const arr = JSON.parse(m[0]);
  return (Array.isArray(arr) ? arr : []).map((x) => (typeof x === 'string' ? x : x?.title ?? x?.step ?? JSON.stringify(x))).map((s) => String(s).trim()).filter(Boolean).slice(0, 5);
}

// Splits a session of `total` minutes into concrete timed blocks, e.g. an hour of study into 10-minute steps.
export async function timeboxTask(title: string, total: number, notes: string | undefined, lang: string): Promise<{ minutes: number; step: string }[]> {
  const text = await InvokeLLM(
    `Plan a ${total}-minute work session for this task: "${title}"${notes ? ` (notes: ${notes})` : ''}. ` +
      'Split it into consecutive timed blocks of 5 to 15 minutes. Each block is one concrete physical action that starts with a verb, ' +
      'at most 9 words (for studying, e.g. open the book and sit at the desk, read section 1, summarise in your own words, test yourself). ' +
      `The minutes must add up to exactly ${total}. Reply ONLY with a JSON array like [{"minutes": 10, "step": "..."}], text in ${lang === 'ar' ? 'Arabic' : 'English'}.`,
    0.5,
  );
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) throw new Error('bad AI reply');
  const raw = (JSON.parse(m[0]) as any[])
    .map((x) => ({ minutes: Math.max(1, Math.round(Number(x?.minutes) || 0)), step: String(x?.step ?? x?.title ?? '').trim() }))
    .filter((x) => x.step)
    .slice(0, 16);
  if (!raw.length) throw new Error('bad AI reply');
  // the model's arithmetic is not trusted: the last block absorbs any difference
  const sum = raw.reduce((a, x) => a + x.minutes, 0);
  raw[raw.length - 1].minutes = Math.max(1, raw[raw.length - 1].minutes + total - sum);
  return raw;
}

export const splitTask = (title: string, lang: string) => llmList(`Break this task into concrete, ordered steps: "${title}".`, lang);

export const splitGoal = (title: string, description: string | undefined, from: string, to: string, lang: string) =>
  llmList(`A person has this ${from} goal: "${title}"${description ? ` (${description})` : ''}. Propose sub-goals for the ${to} horizon that lead to it.`, lang);

export const suggestGifts = async (recipient: string, occasion: string, min: number, max: number, lang: string) => {
  const text = await InvokeLLM(
    `Suggest exactly 5 gift ideas for "${recipient}" for the occasion "${occasion}" with a budget between ${min} and ${max} SAR. Reply ONLY with a JSON array of 5 short strings in ${lang === 'ar' ? 'Arabic' : 'English'}.`,
  );
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) throw new Error('bad AI reply');
  return (JSON.parse(m[0]) as unknown[]).map(String).slice(0, 5);
};

// The whole file as bytes. Read as base64 through the long-standing API: on the phone the newer
// File.bytes() came back nearly empty for a 124 KB recording.
async function readFileBytes(uri: string): Promise<Uint8Array> {
  const b64 = await LegacyFS.readAsStringAsync(uri, { encoding: LegacyFS.EncodingType.Base64 });
  const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < table.length; i++) lookup[table.charCodeAt(i)] = i;
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = lookup[clean.charCodeAt(i)], b = lookup[clean.charCodeAt(i + 1)];
    const c = lookup[clean.charCodeAt(i + 2)], d = lookup[clean.charCodeAt(i + 3)];
    out[o++] = (a << 2) | (b >> 4);
    if (i + 2 < clean.length) out[o++] = ((b & 15) << 4) | (c >> 2);
    if (i + 3 < clean.length) out[o++] = ((c & 3) << 6) | d;
  }
  return out.subarray(0, o);
}

// Whisper fills silence with subtitle credits it learned from video; those are not what the user said.
const SILENCE = [/ترجمة نانسي قنقر/, /اشتركوا? في القناة/, /شكرا(ً)? (لكم )?على المشاهدة/, /^(\.|…|\s)*$/, /thanks? for watching/i, /subtitles? by/i, /please subscribe/i];
const dropSilenceText = (text: string) => (SILENCE.some((r) => r.test(text)) ? '' : text);

// A multipart/form-data body from text fields and one file, as bytes.
function multipart(fields: [string, string][], file: { field: string; name: string; type: string; data: Uint8Array }) {
  const boundary = `----hayati${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  const enc = new TextEncoder();
  const head = fields.map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('') +
    `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`;
  const a = enc.encode(head);
  const b = enc.encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(a.length + file.data.length + b.length);
  body.set(a, 0);
  body.set(file.data, a.length);
  body.set(b, a.length + file.data.length);
  return { body, type: `multipart/form-data; boundary=${boundary}` };
}

export async function TranscribeAudio(uri: string, lang: string): Promise<string> {
  const ai = await getAI();
  // only the main service (Groq) transcribes; the fallback has no speech model
  const all = routes(ai, 'main');
  if (!all.length) throw new NoKeyError();
  // the request body is built by hand: the phone's fetch rejects React Native's {uri} form parts
  const raw = (uri.split('?')[0].split('.').pop() ?? '').toLowerCase();
  const ext = ['m4a', 'mp4', 'aac', 'webm', 'mp3', 'wav', 'ogg', '3gp'].includes(raw) ? raw : Platform.OS === 'web' ? 'webm' : 'm4a';
  const audio = Platform.OS === 'web' ? new Uint8Array(await (await fetch(uri)).arrayBuffer()) : await readFileBytes(uri);
  // an m4a header alone is about a kilobyte: anything that small holds no sound
  if (audio.length < 1500) throw new Error('EMPTY_AUDIO');
  let first: unknown;
  for (const r of all) {
    const { body, type } = multipart([['model', ai.sttModel], ['language', lang]], { field: 'file', name: `audio.${ext}`, type: `audio/${ext === 'webm' ? 'webm' : 'm4a'}`, data: audio });
    try {
      const res = await fetch(`${r.url.replace(/\/$/, '')}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${r.key}`, 'Content-Type': type }, body });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
      return dropSilenceText(String((await res.json()).text ?? '').trim());
    } catch (e) {
      first ??= e;
      logError('transcribe', e);
    }
  }
  throw first;
}

// "Upload" = keep a permanent copy in the app's document folder and return its URI.
export async function UploadFile(uri: string, name?: string): Promise<string> {
  if (Platform.OS === 'web' || /^https?:/.test(uri)) return uri;
  const ext = (name ?? uri).split('.').pop()?.split('?')[0] || 'bin';
  const dest = new File(Paths.document, `${Date.now().toString(36)}.${ext}`);
  new File(uri).copy(dest);
  return dest.uri;
}

export async function pickImage(): Promise<string | undefined> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.7 });
  if (r.canceled || !r.assets?.[0]) return undefined;
  return UploadFile(r.assets[0].uri, r.assets[0].fileName ?? undefined);
}

export async function pickDocument(type: string | string[] = '*/*'): Promise<{ uri: string; name: string } | undefined> {
  const r = await DocumentPicker.getDocumentAsync({ type, copyToCacheDirectory: true });
  if (r.canceled || !r.assets?.[0]) return undefined;
  return { uri: r.assets[0].uri, name: r.assets[0].name };
}

export async function pickAttachment(): Promise<string | undefined> {
  const d = await pickDocument();
  return d && UploadFile(d.uri, d.name);
}

// Opens the device mail app with the message filled in; there is no server to send it silently.
export function SendEmail(o: { to: string; subject: string; body: string }) {
  return Linking.openURL(`mailto:${encodeURIComponent(o.to)}?subject=${encodeURIComponent(o.subject)}&body=${encodeURIComponent(o.body)}`);
}

// Pollinations renders an image straight from the URL, no key needed.
export const GenerateImage = (prompt: string) =>
  `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=512&nologo=true&seed=${Math.floor(Math.random() * 1e6)}`;

export function GenerateSpeech(text: string, lang: string) {
  Speech.stop();
  Speech.speak(text, { language: lang === 'ar' ? 'ar-SA' : 'en-US' });
}

// Reads the first sheet of an .xlsx/.xls/.csv file into rows keyed by lower-cased header.
export async function ExtractDataFromUploadedFile(uri: string): Promise<Record<string, any>[]> {
  const buf = Platform.OS === 'web' ? await (await fetch(uri)).arrayBuffer() : await new File(uri).arrayBuffer();
  const XLSX = await import('xlsx');
  const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true });
  const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false, dateNF: 'yyyy-mm-dd' });
  return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim().toLowerCase(), typeof v === 'string' ? v.trim() : v])));
}

// First non-empty value among header aliases (English or Arabic).
export const col = (row: Record<string, any>, ...names: string[]) => {
  for (const n of names) if (row[n] !== undefined && row[n] !== '') return String(row[n]);
  return '';
};

export const suggestTasks = (goals: string[], existing: string[], lang: string) =>
  llmList(
    `Suggest 5 small, concrete tasks a person can do today.${goals.length ? ` Their goals: ${goals.slice(0, 8).join('; ')}.` : ''}${existing.length ? ` Do not repeat these: ${existing.slice(0, 12).join('; ')}.` : ''} Each task at most 6 words.`,
    lang,
  );

export type SmartTask = { title?: string; date?: string; time?: string; minutes?: number; priority?: 'low' | 'medium' | 'high'; goal?: string; steps?: string[] };

// Turns a rough sentence into a ready task: a clean title, the best free time, a length, a priority,
// the goal it serves and its steps. `busy` lists what is already booked so the time does not collide.
export async function smartTask(text: string, ctx: { today: string; now: string; date: string; busy: string[]; goals: string[] }, lang: string): Promise<SmartTask> {
  const reply = await InvokeLLM(
    [
      {
        role: 'system',
        content:
          `You plan one task for a person. Today is ${ctx.today}, the time is ${ctx.now}. The day they picked is ${ctx.date}. ` +
          `Already booked that day: ${ctx.busy.join('; ') || 'nothing'}. Their goals: ${ctx.goals.join('; ') || 'none'}. ` +
          `Reply ONLY with a JSON object: {"title": short clear title in ${lang === 'ar' ? 'Arabic' : 'English'}, "date": "YYYY-MM-DD", "time": "HH:MM" in a free slot after now and before 22:00, ` +
          `"minutes": realistic length as a number, "priority": "low"|"medium"|"high", "goal": the exact goal text it serves or "", "steps": 3 to 5 short concrete steps in ${lang === 'ar' ? 'Arabic' : 'English'}}. ` +
          `Keep any date or time the person stated.`,
      },
      { role: 'user', content: text },
    ],
    0.3,
  );
  // validated against a schema: a malformed reply is an error the screen shows, never half-saved data
  const r = parseAI(SmartTaskSchema, reply);
  if (!r.ok) throw new Error(`AI reply rejected: ${r.errors.slice(0, 3).join('; ')}`);
  const o = r.value;
  return { title: o.title, date: o.date, time: o.time, minutes: o.minutes, priority: o.priority, goal: o.goal, steps: o.steps?.map((x) => cleanTitle(x)).filter(Boolean).slice(0, 6) };
}

export type Step = { title: string; minutes?: number };
/**
 * Breaks a task into concrete steps with realistic minutes. The reply must pass BreakdownSchema;
 * one automatic retry, then the error reaches the screen. `avoid` asks for a different set (regenerate).
 */
export async function breakdownTask(title: string, o: { total?: number; notes?: string; avoid?: string[] }, lang: string): Promise<Step[]> {
  const language = lang === 'ar' ? 'Arabic' : 'English';
  const ask = (strict: boolean) =>
    InvokeLLM(
      [
        {
          role: 'system',
          content:
            `You break one task into 3-7 concrete, ordered, physical next actions in ${language}. Each step starts with a verb and is under 12 words. ` +
            (o.total ? `The minutes of all steps must add up to about ${o.total}. ` : 'Give each step realistic minutes (5-120). ') +
            (o.avoid?.length ? `Give a DIFFERENT breakdown than: ${o.avoid.join(' | ')}. ` : '') +
            `Reply ONLY with JSON: {"steps":[{"title":"...","minutes":number}]}` + (strict ? ' No prose, no markdown.' : ''),
        },
        { role: 'user', content: o.notes ? `${title}\n${o.notes}` : title },
      ],
      o.avoid?.length ? 0.8 : 0.4,
    );
  let r = parseAI(BreakdownSchema, await ask(false));
  if (!r.ok) r = parseAI(BreakdownSchema, await ask(true));
  if (!r.ok) throw new Error(`AI reply rejected: ${r.errors.slice(0, 3).join('; ')}`);
  return (r.value.steps ?? []).map((x) => ({ title: cleanTitle(x.title ?? ""), minutes: x.minutes })).filter((x) => x.title.length > 1);
}
