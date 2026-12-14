import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import type { Base, EntityMap, EntityName } from './types';
import { TASK_SCHEMA_VERSION, migrateTask } from '../core/task';

// Every entity is one AsyncStorage key holding a JSON array, mirrored in memory so screens read synchronously.
const cache: Partial<Record<EntityName, any[]>> = {};
const pending: Partial<Record<EntityName, Promise<void>>> = {};
const listeners: Partial<Record<EntityName, Set<() => void>>> = {};
const EMPTY: any[] = [];
let currentUserId = 'local';

export const setCurrentUser = (id: string) => {
  currentUserId = id;
};

const key = (name: EntityName) => `db:${name}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

function emit(name: EntityName) {
  listeners[name]?.forEach((l) => l());
}

function ensure(name: EntityName): Promise<void> {
  if (!pending[name]) {
    pending[name] = AsyncStorage.getItem(key(name))
      .then(async (raw) => {
        const rows: any[] = raw ? JSON.parse(raw) : [];
        // tasks from before the v2 model are migrated once; the original JSON is kept as a backup first
        if (name === 'DailyTask' && rows.some((r) => (r.schema_version ?? 1) < TASK_SCHEMA_VERSION)) {
          const bk = `backup:v1:${key(name)}`;
          if (!(await AsyncStorage.getItem(bk))) await AsyncStorage.setItem(bk, raw!);
          const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } })();
          const next = rows.map((r) => migrateTask(r, tz));
          await AsyncStorage.setItem(key(name), JSON.stringify(next));
          cache[name] = next;
        } else cache[name] = rows;
      })
      .catch(() => {
        cache[name] = [];
      })
      .then(() => emit(name));
  }
  return pending[name]!;
}

// Turning a whole list into text is the slow part of a save and used to run before the next frame on every
// tick. Screens now redraw from memory at once and the write follows a moment later, one per burst of
// changes; leaving the app writes whatever is still waiting.
const dirty = new Set<EntityName>();
let writer: ReturnType<typeof setTimeout> | null = null;
export async function flushWrites() {
  if (writer) clearTimeout(writer);
  writer = null;
  const names = [...dirty];
  dirty.clear();
  await Promise.all(names.map((n) => AsyncStorage.setItem(key(n), JSON.stringify(cache[n])).catch((e) => {
    console.warn('save failed', n, e);
    dirty.add(n);
  })));
}
AppState.addEventListener('change', (st) => st !== 'active' && flushWrites());

// The cloud sync listens here: every local change reports the records it added or changed and the ids it
// dropped. Changes that came from the cloud are applied quietly so they are not sent straight back.
type ChangeHook = (name: EntityName, upserts: any[], removedIds: string[]) => void;
let changeHook: ChangeHook | null = null;
export const onLocalChange = (h: ChangeHook | null) => {
  changeHook = h;
};

export const ENTITY_NAMES: EntityName[] = [
  'ActivityLog', 'UserProfile', 'Goal', 'DailyTask', 'Habit', 'HabitLog', 'JournalEntry', 'PomodoroSession', 'FinanceGoal',
  'Transaction', 'Salary', 'LearningItem', 'LearningField', 'LearningTask', 'ContentItem', 'BrainstormIdea', 'KolbSession',
  'GiftSuggestion', 'Client', 'MotivationSettings', 'Reward', 'GoalInterview', 'GoalProfile', 'GoalPlanVersion', 'GoalActivity', 'Page',
];

function commit(name: EntityName, next: any[], quiet = false) {
  const prev = cache[name] ?? EMPTY;
  if (!quiet && changeHook) {
    const before = new Map(prev.map((r) => [r.id, r]));
    const ids = new Set(next.map((r) => r.id));
    const upserts = next.filter((r) => before.get(r.id) !== r);
    const removed = prev.filter((r) => !ids.has(r.id)).map((r) => r.id);
    if (upserts.length || removed.length) changeHook(name, upserts, removed);
  }
  cache[name] = next;
  emit(name);
  dirty.add(name);
  writer ??= setTimeout(flushWrites, 120);
}

type Data<K extends EntityName> = Omit<EntityMap[K], keyof Base>;

// What is already in memory, without waiting: for pure calculations that read another entity.
export const peek = <K extends EntityName>(name: K): EntityMap[K][] => (cache[name] ?? EMPTY) as EntityMap[K][];

// Reads every store in the background so the first visit to a screen finds its data already in memory.
export const preload = (names: EntityName[]) => Promise.all(names.map(ensure));

/** Every record of every store, loaded: what the first sync compares with the cloud. */
export async function allLocal(): Promise<Partial<Record<EntityName, any[]>>> {
  await preload(ENTITY_NAMES);
  return { ...cache };
}

/** Records from another phone: newer copies replace older ones, deletions drop them. Nothing is sent back. */
export async function applyRemote(name: EntityName, upserts: any[], removed: { id: string; at: string }[]) {
  await ensure(name);
  const rows = new Map(cache[name]!.map((r) => [r.id, r]));
  let changed = false;
  for (const u of upserts) {
    const cur = rows.get(u.id);
    if (!cur || String(u.updated_date ?? '') > String(cur.updated_date ?? '')) {
      rows.set(u.id, u);
      changed = true;
    }
  }
  for (const d of removed) {
    const cur = rows.get(d.id);
    // a deletion loses only to an edit made after it
    if (cur && String(cur.updated_date ?? '') <= d.at) {
      rows.delete(d.id);
      changed = true;
    }
  }
  if (changed) commit(name, [...rows.values()], true);
}

export const db = {
  async list<K extends EntityName>(name: K): Promise<EntityMap[K][]> {
    await ensure(name);
    return cache[name] as EntityMap[K][];
  },
  async create<K extends EntityName>(name: K, data: Data<K>): Promise<EntityMap[K]> {
    await ensure(name);
    const now = new Date().toISOString();
    const rec = { ...data, id: uid(), created_date: now, updated_date: now, created_by_id: currentUserId } as unknown as EntityMap[K];
    await commit(name, [...cache[name]!, rec]);
    return rec;
  },
  async bulkCreate<K extends EntityName>(name: K, rows: Data<K>[]): Promise<EntityMap[K][]> {
    await ensure(name);
    const now = new Date().toISOString();
    const recs = rows.map((data) => ({ ...data, id: uid(), created_date: now, updated_date: now, created_by_id: currentUserId }) as unknown as EntityMap[K]);
    await commit(name, [...cache[name]!, ...recs]);
    return recs;
  },
  async update<K extends EntityName>(name: K, id: string, patch: Partial<Data<K>>): Promise<void> {
    await ensure(name);
    const now = new Date().toISOString();
    await commit(name, cache[name]!.map((r) => (r.id === id ? { ...r, ...patch, updated_date: now } : r)));
  },
  async remove<K extends EntityName>(name: K, id: string): Promise<void> {
    await ensure(name);
    await commit(name, cache[name]!.filter((r) => r.id !== id));
  },
  // Puts records back exactly as they were (same ids), replacing any newer copy: the undo of a delete or edit.
  async restore<K extends EntityName>(name: K, recs: EntityMap[K][]): Promise<void> {
    await ensure(name);
    const ids = new Set(recs.map((r) => r.id));
    await commit(name, [...cache[name]!.filter((r) => !ids.has(r.id)), ...recs]);
  },
  async removeWhere<K extends EntityName>(name: K, pred: (r: EntityMap[K]) => boolean): Promise<void> {
    await ensure(name);
    await commit(name, cache[name]!.filter((r) => !pred(r)));
  },
};

export function useEntity<K extends EntityName>(name: K) {
  const items = useSyncExternalStore(
    (cb) => {
      (listeners[name] ??= new Set()).add(cb);
      return () => listeners[name]!.delete(cb);
    },
    () => (cache[name] ?? EMPTY) as EntityMap[K][],
  );
  const [loading, setLoading] = useState(cache[name] === undefined);
  useEffect(() => {
    let live = true;
    ensure(name).then(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [name]);
  return {
    items,
    loading,
    create: (data: Data<K>) => db.create(name, data),
    update: (id: string, patch: Partial<Data<K>>) => db.update(name, id, patch),
    remove: (id: string) => db.remove(name, id),
  };
}

// Small persisted key/value cells (points, settings, …) with the same subscribe-and-read shape.
const kvCache: Record<string, any> = {};
const kvLoaded: Record<string, Promise<void>> = {};
const kvListeners: Record<string, Set<() => void>> = {};

function kvEnsure(k: string) {
  return (kvLoaded[k] ??= AsyncStorage.getItem(`kv:${k}`)
    .then((raw) => {
      if (raw != null) kvCache[k] = JSON.parse(raw);
    })
    .catch(() => {})
    .then(() => kvListeners[k]?.forEach((l) => l())));
}

type KvHook = (k: string, value: unknown) => void;
let kvHook: KvHook | null = null;
export const onLocalKv = (h: KvHook | null) => {
  kvHook = h;
};

/** A setting from another phone, stored without being sent back. */
export async function applyRemoteKv(k: string, value: unknown) {
  await kvEnsure(k);
  if (JSON.stringify(kvCache[k]) === JSON.stringify(value)) return;
  kvCache[k] = value;
  kvListeners[k]?.forEach((l) => l());
  await AsyncStorage.setItem(`kv:${k}`, JSON.stringify(value));
}

export const kv = {
  async get<T>(k: string, fallback: T): Promise<T> {
    await kvEnsure(k);
    return k in kvCache ? kvCache[k] : fallback;
  },
  async set<T>(k: string, value: T) {
    await kvEnsure(k);
    kvCache[k] = value;
    kvListeners[k]?.forEach((l) => l());
    kvHook?.(k, value);
    await AsyncStorage.setItem(`kv:${k}`, JSON.stringify(value));
  },
};

export function useKV<T>(k: string, fallback: T): [T, (v: T) => Promise<void>] {
  // the snapshot must be referentially stable, so the first fallback is the one kept
  const first = useRef(fallback).current;
  const value = useSyncExternalStore(
    (cb) => {
      (kvListeners[k] ??= new Set()).add(cb);
      return () => kvListeners[k].delete(cb);
    },
    () => (k in kvCache ? (kvCache[k] as T) : first),
  );
  useEffect(() => {
    kvEnsure(k);
  }, [k]);
  return [value, (v: T) => kv.set(k, v)];
}
