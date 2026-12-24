// E-mail for the personal assistant, through the Mail app on this Mac: every account added there is read from
// Mail's own local store (read-only, no password ever seen here), and a reply leaves through Mail itself, only
// after the person pressed "send" on the exact text.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.join(os.homedir(), 'Library', 'Mail');
/** macOS closes Mail and Calendar to a program without Full Disk Access; that must not read as "no mail". */
export const reason = (e) => (/EPERM|EACCES|unable to open|authorization denied/i.test(String(e?.message)) ? 'ACCESS' : String(e?.message ?? e));
const root = () => {
  const v = fs.readdirSync(ROOT).filter((n) => /^V\d+$/.test(n)).sort((a, b) => b.slice(1) - a.slice(1))[0];
  if (!v) throw new Error('Mail is not set up on this Mac');
  return path.join(ROOT, v);
};
const withDb = (fn) => {
  const db = new DatabaseSync(path.join(root(), 'MailData', 'Envelope Index'), { readOnly: true });
  try {
    return fn(db);
  } finally {
    db.close();
  }
};
const SELECT = `select m.ROWID id, a.address sender, a.comment name, coalesce(m.subject_prefix,'') || s.subject subject, sum.summary summary,
  datetime(m.date_received,'unixepoch','localtime') date, m.read read, b.url box,
  (select group_concat(ra.address, ', ') from recipients r join addresses ra on ra.ROWID = r.address where r.message = m.ROWID and r.type = 0) sent_to
  from messages m join mailboxes b on b.ROWID = m.mailbox left join addresses a on a.ROWID = m.sender
  left join subjects s on s.ROWID = m.subject left join summaries sum on sum.ROWID = m.summary where m.deleted = 0`;
const row = (r) => ({ id: r.id, from: r.name ? `${r.name} <${r.sender}>` : r.sender, to: r.sent_to ?? '', subject: r.subject ?? '', date: r.date, unread: !r.read, box: decodeURIComponent(r.box.split('/').slice(3).join('/')), summary: (r.summary ?? '').slice(0, 200) });

export const listMail = ({ days = 7, unread = false, query = '', limit = 40 } = {}) =>
  withDb((db) => {
    const where = ["b.url not like '%Junk%' and b.url not like '%Spam%' and b.url not like '%Trash%' and b.url not like '%Deleted%'"];
    const args = [];
    if (Number(days) > 0) where.push('m.date_received >= ?') && args.push(Math.floor(Date.now() / 1000 - Number(days) * 86400));
    if (unread) where.push('m.read = 0');
    if (query) {
      const q = `%${String(query).replace(/[\\%_]/g, '\\$&')}%`;
      where.push("(s.subject like ? escape '\\' or a.address like ? escape '\\' or a.comment like ? escape '\\')") && args.push(q, q, q);
    }
    return db.prepare(`${SELECT} and ${where.join(' and ')} order by m.date_received desc limit ?`).all(...args, Math.min(100, Number(limit) || 40)).map(row);
  });

/** When the newest message of each account arrived: an account that is missing or silent must be visible. */
export const mailAccounts = () => withDb((db) => db.prepare("select (select ra.address from recipients r join addresses ra on ra.ROWID=r.address join messages x on x.ROWID=r.message join mailboxes bx on bx.ROWID=x.mailbox where substr(bx.url,1,43)=substr(b.url,1,43) group by 1 order by count(*) desc limit 1) address, datetime(max(m.date_received),'unixepoch','localtime') newest, count(*) messages from messages m join mailboxes b on b.ROWID=m.mailbox group by substr(b.url,1,43)").all().map((x) => ({ ...x })));

export const mailItem = (id) => withDb((db) => {
  const r = db.prepare(`${SELECT} and m.ROWID = ?`).get(Number(id));
  return r ? { ...row(r), address: r.sender } : null;
});

/* ── the message file ── */
const words = (s) => s.replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=\s*/gi, (_, cs, enc, v) => decode(enc.toLowerCase() === 'b' ? Buffer.from(v, 'base64') : qp(v.replace(/_/g, ' ')), cs));
const qp = (s) => Buffer.from(s.replace(/=\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
function decode(buf, charset = 'utf-8') {
  try {
    return new TextDecoder(charset.trim().toLowerCase()).decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}
export const htmlText = (h) =>
  h.replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => (Number(n) <= 0x10ffff ? String.fromCodePoint(Number(n)) : '')).replace(/&amp;/g, '&')
    .replace(/[ \t\u200b-\u200f\u034f\u00ad]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** The readable text of a raw message (held as latin1, one char a byte) and the names of its attachments. */
export function mime(raw, depth = 0) {
  const cut = raw.search(/\r?\n\r?\n/);
  const head = (cut < 0 ? raw : raw.slice(0, cut)).replace(/\r?\n[ \t]+/g, ' ');
  const body = cut < 0 ? '' : raw.slice(cut).replace(/^\r?\n\r?\n/, '');
  const h = (n) => head.match(new RegExp(`^${n}:\\s*(.*)$`, 'im'))?.[1] ?? '';
  const type = h('content-type') || 'text/plain';
  const name = words((type + ';' + h('content-disposition')).match(/name\*?="?([^";]+)/i)?.[1] ?? '');
  const boundary = type.match(/boundary="?([^";]+)"?/i)?.[1];
  if (/^multipart\//i.test(type) && boundary && depth < 8) {
    const parts = body.split(`--${boundary}`).slice(1).filter((p) => !p.startsWith('--')).map((p) => mime(p.replace(/^\r?\n/, ''), depth + 1));
    const files = parts.flatMap((p) => p.files);
    if (/alternative/i.test(type)) return { ...(parts.find((p) => p.plain && p.text) ?? parts.find((p) => p.text) ?? { text: '' }), files };
    return { text: parts.map((p) => p.text).filter(Boolean).join('\n\n'), files };
  }
  if (name || !/^text\//i.test(type)) return { text: '', files: name ? [name] : [] };
  const enc = h('content-transfer-encoding').trim().toLowerCase();
  const buf = enc === 'base64' ? Buffer.from(body.replace(/\s/g, ''), 'base64') : enc === 'quoted-printable' ? qp(body) : Buffer.from(body, 'latin1');
  const text = decode(buf, type.match(/charset="?([^";\s]+)/i)?.[1]);
  const html = /^text\/html/i.test(type);
  return { text: html ? htmlText(text) : text.trim(), files: [], plain: !html };
}

const find = (dir, names) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const hit = find(p, names);
      if (hit) return hit;
    } else if (names.includes(e.name)) return p;
  }
  return null;
};
export function readMail(id) {
  const item = mailItem(id);
  if (!item) throw new Error('no such message');
  const file = find(root(), [`${Number(id)}.emlx`, `${Number(id)}.partial.emlx`]);
  if (!file) return { ...item, text: item.summary, note: 'the full message is not downloaded in Mail' };
  const buf = fs.readFileSync(file);
  const nl = buf.indexOf(10);
  const m = mime(buf.subarray(nl + 1, nl + 1 + parseInt(buf.subarray(0, nl).toString(), 10)).toString('latin1'));
  return { ...item, text: m.text.slice(0, 20_000), attachments: m.files };
}

/* ── sending ── */
const SCRIPT = `on run argv
  set {rid, box, toAddr, subj, txt} to argv
  tell application "Mail"
    if rid is "" then
      set m to make new outgoing message with properties {subject:subj, content:txt, visible:false}
      tell m to make new to recipient at end of to recipients with properties {address:toAddr}
    else
      set src to missing value
      repeat with a in accounts
        repeat with b in mailboxes of a
          if name of b is box then
            set found to (messages of b whose id is (rid as integer))
            if (count of found) > 0 then
              set src to item 1 of found
              exit repeat
            end if
          end if
        end repeat
        if src is not missing value then exit repeat
      end repeat
      if src is missing value then error "the message was not found in Mail"
      if (extract address from (sender of src)) is not toAddr then error "the recipient does not match"
      set m to reply src opening window no
      set content of m to txt
      if (count of to recipients of m) is not 1 or (address of to recipient 1 of m) is not toAddr then
        delete every to recipient of m
        tell m to make new to recipient at end of to recipients with properties {address:toAddr}
      end if
    end if
    if not (send m) then error "Mail refused to send"
  end tell
  return "sent"
end run`;
const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

/** What will really be sent. For a reply the address comes from the message itself, never from the model. */
export function envelope({ reply_to, to, subject, body }) {
  const text = String(body ?? '').trim();
  if (!text) throw new Error('empty message');
  if (reply_to) {
    const m = mailItem(reply_to);
    if (!m) throw new Error('no such message');
    return { rid: String(m.id), box: m.box.split('/').pop(), to: m.address, subject: m.subject, body: text };
  }
  if (!ADDRESS.test(String(to ?? ''))) throw new Error('bad address');
  return { rid: '', box: '', to: String(to), subject: String(subject ?? '').replace(/[\r\n]+/g, ' ').slice(0, 300), body: text };
}
export const sendMail = (o) => new Promise((resolve, reject) => {
  const e = envelope(o);
  execFile('/usr/bin/osascript', ['-e', SCRIPT, e.rid, e.box, e.to, e.subject, e.body], { timeout: 90_000 }, (err, _out, stderr) => {
    if (!err) return resolve({ sent: true, to: e.to });
    // a timeout says nothing about whether it left: never invite a second send blindly
    if (err.killed) return reject(new Error('UNKNOWN'));
    reject(new Error(/-1743/.test(stderr) ? 'PERMISSION' : stderr.trim().slice(0, 300) || err.message));
  });
});
