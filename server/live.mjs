// The state of things this minute: every project's repository, and the calendar of this Mac. Read-only.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const git = (dir, ...args) => new Promise((r) => execFile('git', ['--no-optional-locks', '-C', dir, ...args], { timeout: 20_000, maxBuffer: 8e6 }, (e, out) => r(e ? null : out.trim())));

/** Repositories in the allowed folders, at most two levels down, each once whatever links lead to it. */
export function repos(folders) {
  const seen = new Set();
  const visit = (dir, depth) => {
    let real;
    try { real = fs.realpathSync(dir); } catch { return; }
    if (seen.has(real)) return;
    if (fs.existsSync(path.join(real, '.git'))) return void seen.add(real);
    if (depth === 2) return;
    let entries = [];
    try { entries = fs.readdirSync(real, { withFileTypes: true }); } catch {}
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') visit(path.join(real, e.name), depth + 1);
  };
  folders.forEach((f) => visit(f, 0));
  return [...seen];
}

// Counting changed files reads the whole tree (a minute for all of them together), so only a named project gets it.
async function state(dir, commits, files) {
  const [branch, log, status, week, ahead] = await Promise.all([
    git(dir, 'branch', '--show-current'),
    git(dir, 'log', `-${commits}`, '--format=%ad %s', '--date=format:%Y-%m-%d %H:%M'),
    files ? git(dir, 'status', '--porcelain', '--untracked-files=normal') : undefined,
    git(dir, 'rev-list', '--count', '--since=7.days', 'HEAD'),
    git(dir, 'rev-list', '--count', '@{upstream}..HEAD'),
  ]);
  return {
    name: path.basename(dir), path: dir, branch: branch || 'detached', commits_last_7_days: Number(week ?? 0),
    ...(files ? { uncommitted_files: status == null ? 'unknown' : status ? status.split('\n').length : 0 } : {}),
    not_pushed: ahead == null ? 'no upstream branch' : Number(ahead), last_commits: log ? log.split('\n') : ['no commits'],
  };
}
export async function projectsLive(folders, name = '') {
  const list = repos(folders).filter((d) => !name || d.toLowerCase().includes(String(name).toLowerCase()));
  const out = [];
  // a few at a time: they share one external disk
  for (let i = 0; i < list.length; i += 6) out.push(...(await Promise.all(list.slice(i, i + 6).map((d) => state(d, name ? 15 : 2, !!name)))));
  return out.sort((a, b) => String(b.last_commits[0]).localeCompare(String(a.last_commits[0])));
}

const APPLE = 978307200;
export function calendar({ days = 7, from } = {}) {
  const db = new DatabaseSync(path.join(os.homedir(), 'Library/Group Containers/group.com.apple.calendar/Calendar.sqlitedb'), { readOnly: true });
  try {
    const start = from ? new Date(`${from}T00:00:00`) : new Date(new Date().setHours(0, 0, 0, 0));
    if (Number.isNaN(+start)) throw new Error('bad date');
    const a = start / 1000 - APPLE;
    return db.prepare(`select i.summary title, c.title calendar, i.all_day all_day, datetime(coalesce(o.occurrence_start_date, o.occurrence_date) + ${APPLE},'unixepoch','localtime') start,
      datetime(coalesce(o.occurrence_end_date, o.occurrence_date + 86399) + ${APPLE},'unixepoch','localtime') end, l.title place from OccurrenceCache o join CalendarItem i on i.ROWID = o.event_id
      join Calendar c on c.ROWID = o.calendar_id left join Location l on l.ROWID = i.location_id
      where coalesce(o.occurrence_end_date, o.occurrence_date + 86399) >= ? and coalesce(o.occurrence_start_date, o.occurrence_date) < ? group by o.event_id, coalesce(o.occurrence_start_date, o.occurrence_date) order by coalesce(o.occurrence_start_date, o.occurrence_date) limit 200`)
      .all(a, a + Math.min(90, Number(days) || 7) * 86400).map((x) => ({ ...x }));
  } finally {
    db.close();
  }
}
