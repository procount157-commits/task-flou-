import AsyncStorage from '@react-native-async-storage/async-storage';
import { initializeApp } from 'firebase/app';
import * as FA from 'firebase/auth';
import { collection, doc, initializeFirestore, onSnapshot, writeBatch, type Firestore } from 'firebase/firestore';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { allLocal, applyRemote, applyRemoteKv, kv, onLocalChange, onLocalKv } from './db';
import type { EntityName } from './types';
import { type CloudDoc, docId, recordsToSend, settingsToSend } from '../core/syncplan';

// One Google account, many phones: every record lives in the user's own folder in Firestore
// (users/<uid>/rows), and each phone keeps its full local copy, so the app works offline and catches up later.

const CONFIG = {
  apiKey: 'AIzaSyCQw2L3vzmTR8m-bI3q2C5E94QifJWWh9I',
  authDomain: 'hayati-d5ef2.firebaseapp.com',
  projectId: 'hayati-d5ef2',
  storageBucket: 'hayati-d5ef2.firebasestorage.app',
  messagingSenderId: '88482627261',
  appId: '1:88482627261:web:e4c427bd213c039dd3c1d4',
};
export const WEB_CLIENT_ID = '88482627261-f6vsg2k7d8lfbliisngq8pt9dlnos4en.apps.googleusercontent.com';

// settings that belong to the person, not to one phone
const SHARED_KV = ['navbar', 'navbar:v', 'points', 'muse:mine', 'lists', 'checkin', 'autosplit', 'alarms', 'lock:schedules',
  'pomodoro:settings', 'plan', 'invites', 'coach:messages', 'checkin:speak', 'notify:tone', 'review:last', 'ai', 'tasks:view', 'tasks:collapsed', 'tasks:group'];

const app = initializeApp(CONFIG);
const auth: FA.Auth = Platform.OS === 'web'
  ? FA.getAuth(app)
  : FA.initializeAuth(app, { persistence: (FA as any).getReactNativePersistence(AsyncStorage) });
const store: Firestore = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });

export type CloudState = { user: { uid: string; name: string; email: string } | null; status: 'off' | 'syncing' | 'ok' | 'offline'; last: number | null };
let state: CloudState = { user: null, status: 'off', last: null };
const watchers = new Set<() => void>();
const set = (p: Partial<CloudState>) => {
  state = { ...state, ...p };
  watchers.forEach((w) => w());
};
export const useCloud = () => useSyncExternalStore((cb) => (watchers.add(cb), () => watchers.delete(cb)), () => state);

// ---- the outbox: writes wait here (and on disk) until the cloud has them ----
const QKEY = 'sync:queue';
let queue: Record<string, CloudDoc> = {};
let device = '';
let uid: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

const saveQueue = () => AsyncStorage.setItem(QKEY, JSON.stringify(queue)).catch(() => {});
function put(d: CloudDoc) {
  queue[docId(d.e, d.k)] = { ...d, by: device };
  saveQueue();
  timer ??= setTimeout(flush, 700);
}

async function flush() {
  timer = null;
  if (!uid) return;
  const ids = Object.keys(queue).slice(0, 400);
  if (!ids.length) return;
  const batch = writeBatch(store);
  for (const id of ids) batch.set(doc(store, 'users', uid, 'rows', id), queue[id]);
  try {
    await batch.commit();
    const sent = new Set(ids);
    for (const id of sent) delete queue[id];
    saveQueue();
    set({ status: 'ok', last: Date.now() });
    if (Object.keys(queue).length) timer = setTimeout(flush, 200);
  } catch {
    set({ status: 'offline' });
    timer = setTimeout(flush, 30_000);
  }
}

const recordDoc = (e: string, rec: any): CloudDoc => ({ e, k: rec.id, j: JSON.stringify(rec), t: String(rec.updated_date ?? new Date().toISOString()), x: false });

// ---- live link ----
let unsub: (() => void) | null = null;

async function start(id: string) {
  if (uid === id && unsub) return;
  stop();
  uid = id;
  set({ status: 'syncing' });
  device ||= (await AsyncStorage.getItem('sync:device')) ?? '';
  if (!device) {
    device = Math.random().toString(36).slice(2, 12);
    AsyncStorage.setItem('sync:device', device);
  }
  queue = JSON.parse((await AsyncStorage.getItem(QKEY)) ?? '{}');
  onLocalChange((e, ups, removed) => {
    const at = new Date().toISOString();
    for (const r of ups) put(recordDoc(e, r));
    for (const k of removed) put({ e, k, j: null, t: at, x: true });
  });
  onLocalKv((k, v) => {
    if (SHARED_KV.includes(k)) put({ e: 'kv', k, j: JSON.stringify(v ?? null), t: new Date().toISOString(), x: false });
  });

  let first = true;
  unsub = onSnapshot(collection(store, 'users', id, 'rows'), async (snap) => {
    const byStore = new Map<string, { ups: any[]; gone: { id: string; at: string }[] }>();
    const seen = new Map<string, CloudDoc>();
    for (const ch of snap.docChanges()) {
      if (ch.type === 'removed') continue;
      const d = ch.doc.data() as CloudDoc;
      seen.set(ch.doc.id, d);
      if (ch.doc.metadata.hasPendingWrites || (!first && d.by === device)) continue;
      if (d.e === 'kv') {
        if (SHARED_KV.includes(d.k) && d.j != null) await applyRemoteKv(d.k, JSON.parse(d.j));
        continue;
      }
      const g = byStore.get(d.e) ?? { ups: [], gone: [] };
      if (d.x) g.gone.push({ id: d.k, at: d.t });
      else if (d.j) g.ups.push(JSON.parse(d.j));
      byStore.set(d.e, g);
    }
    for (const [e, g] of byStore) await applyRemote(e as EntityName, g.ups, g.gone);
    if (first) {
      first = false;
      // what this phone had before it was linked goes up once
      const local = await allLocal();
      for (const { e, rec } of recordsToSend(local as any, seen)) put(recordDoc(e, rec));
      const mine: Record<string, unknown> = {};
      for (const k of SHARED_KV) mine[k] = await kv.get(k, undefined);
      for (const [k, v] of settingsToSend(mine, seen)) put({ e: 'kv', k, j: JSON.stringify(v), t: new Date().toISOString(), x: false });
    }
    set({ status: 'ok', last: Date.now() });
  }, () => set({ status: 'offline' }));
  flush();
}

function stop() {
  unsub?.();
  unsub = null;
  uid = null;
  onLocalChange(null);
  onLocalKv(null);
}

let started = false;
/** Called once at launch: follows the signed-in Google account and keeps the link open. */
export function initCloud() {
  if (started) return;
  started = true;
  FA.onAuthStateChanged(auth, (u) => {
    if (u) {
      set({ user: { uid: u.uid, name: u.displayName ?? '', email: u.email ?? '' } });
      start(u.uid);
    } else {
      stop();
      set({ user: null, status: 'off' });
    }
  });
  AppState.addEventListener('change', (s) => s === 'active' && uid && flush());
}

/** Opens Google's account picker and links this phone. */
export async function signInWithGoogle() {
  if (Platform.OS === 'web') {
    const provider = new FA.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      const r = await FA.signInWithPopup(auth, provider);
      return { uid: r.user.uid, name: r.user.displayName ?? '', email: r.user.email ?? '' };
    } catch (e: any) {
      // a browser that blocks the popup (or an embedded one) gets the full-page Google sign-in instead;
      // the page comes back signed in and `takeRedirect` finishes the link
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'].includes(e?.code)) {
        await FA.signInWithRedirect(auth, provider);
        return null;
      }
      throw e;
    }
  }
  const { GoogleSignin } = require('@react-native-google-signin/google-signin');
  GoogleSignin.configure({ webClientId: WEB_CLIENT_ID });
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const res = await GoogleSignin.signIn();
  if (res?.type === 'cancelled') return null;
  const token = res?.data?.idToken ?? res?.idToken;
  if (!token) throw new Error('no id token');
  const r = await FA.signInWithCredential(auth, FA.GoogleAuthProvider.credential(token));
  return { uid: r.user.uid, name: r.user.displayName ?? '', email: r.user.email ?? '' };
}

/** On the web, the account a full-page Google sign-in came back with (null when there was none). */
export async function takeRedirect() {
  if (Platform.OS !== 'web') return null;
  const r = await FA.getRedirectResult(auth).catch(() => null);
  return r ? { uid: r.user.uid, name: r.user.displayName ?? '', email: r.user.email ?? '' } : null;
}

/** Why a Google sign-in failed, in words a person can act on. */
export function signInError(e: any, lang: 'ar' | 'en'): string {
  const code = String(e?.code ?? e?.message ?? e);
  const ar: Record<string, string> = {
    'auth/unauthorized-domain': 'هذا العنوان غير مسموح في Firebase — أضِفه في Authentication › Settings › Authorized domains',
    'auth/popup-closed-by-user': 'أُغلقت نافذة Google قبل اختيار الحساب',
    'auth/cancelled-popup-request': 'فُتحت نافذة دخول أخرى — حاول مرة واحدة',
    'auth/network-request-failed': 'لا اتصال بالإنترنت أو Google محجوب',
    'auth/operation-not-allowed': 'الدخول بـ Google غير مفعّل في مشروع Firebase',
    'auth/internal-error': 'خطأ داخلي من Google — أعد المحاولة',
  };
  const en: Record<string, string> = {
    'auth/unauthorized-domain': 'This address is not allowed in Firebase — add it under Authentication › Settings › Authorized domains',
    'auth/popup-closed-by-user': 'The Google window was closed before choosing an account',
    'auth/cancelled-popup-request': 'Another sign-in window was open — try once',
    'auth/network-request-failed': 'No internet, or Google is blocked',
    'auth/operation-not-allowed': 'Google sign-in is not enabled in the Firebase project',
    'auth/internal-error': 'Internal Google error — try again',
  };
  return `${(lang === 'ar' ? ar : en)[code] ?? ''} (${code})`.trim();
}

export async function signOutGoogle() {
  await flush().catch(() => {});
  await FA.signOut(auth);
  if (Platform.OS !== 'web') {
    const { GoogleSignin } = require('@react-native-google-signin/google-signin');
    await GoogleSignin.signOut().catch(() => {});
  }
}
