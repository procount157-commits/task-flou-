import { requireOptionalNativeModule } from 'expo';

import { logError } from './errlog';
import { type MuseQuestion, wakeLines } from './museBank';
import type { Alarm } from './types';

type PhoneLockNative = {
  canOverlay?(): boolean;
  requestOverlay?(): void;
  setOverlay?(on: boolean): void;
  overlayWanted?(): boolean;
  syncCalendar?(account: string): boolean;
  isAdmin(): boolean;
  requestAdmin(explanation: string): void;
  removeAdmin(): void;
  lockNow(): boolean;
  startLock(minutes: number): boolean;
  lockEndsAt(): number;
  pin(): void;
  unpin(): void;
  scheduleLock(code: number, atMillis: number, minutes: number): boolean;
  cancelLock(code: number): void;
  setHourly(enabled: boolean, fromHour: number, toHour: number, payload: string): void;
  showHourly(): void;
  takeHourly?(): string;
  scheduleNudges?(json: string): void;
  setSpeak?(on: boolean): void;
  setReminderTone?(tone: string): void;
  speak?(text: string): void;
  showLive?(title: string, text: string, endAt: number, url: string): void;
  clearLive?(): void;
  setWidget?(json: string): void;
  takeWidgetDone?(): string;
  closeHourly?(): void;
  currentMuse?(): string;
  startFocus?(minutes: number): void;
  stopFocus?(): void;
  focusEndsAt?(): number;
  health?(): string;
  openHealth?(what: string): boolean;
  duckAlarm?(on: boolean): void;
  alarmWalking?(on: boolean): void;
  setAlarmOptions?(json: string): void;
  scheduleAlarm(code: number, atMillis: number, id: string, sound: string, label: string): void;
  clearAlarms(): void;
  startRinging(id: string, sound: string, label: string): void;
  stopRinging(): void;
  ringingId(): string;
  pickRingtone(current: string): Promise<{ uri: string; title: string } | null>;
};

// Android only (modules/phone-lock); null on the web, on iOS and in Expo Go.
const native = requireOptionalNativeModule<PhoneLockNative>('PhoneLock');

export const lockAvailable = !!native;
export const MAX_LOCK_MINUTES = 180;

const safe = <T,>(run: (m: PhoneLockNative) => T, fallback: T): T => {
  try {
    return native ? run(native) : fallback;
  } catch (e) {
    logError('phone-lock', e);
    return fallback;
  }
};

export const isLockAdmin = () => safe((m) => m.isAdmin(), false);
export const requestLockAdmin = (explanation: string) => safe((m) => m.requestAdmin(explanation), undefined);
export const removeLockAdmin = () => safe((m) => m.removeAdmin(), undefined);
export const lockScreenNow = () => safe((m) => m.lockNow(), false);
export const startPhoneLock = (minutes: number) => safe((m) => m.startLock(minutes), false);
export const pinApp = () => safe((m) => m.pin(), undefined);
export const unpinApp = () => safe((m) => m.unpin(), undefined);

/* ───────── scheduled locks ───────── */
export type LockSchedule = { id: string; time: string; days: number[]; minutes: number; enabled: boolean; label?: string };
const SLOTS = 12;

// Books each enabled schedule for the coming week. Android forgets alarms on restart and the window
// is seven days, so this runs again every time the app opens.
export function syncLockSchedules(list: LockSchedule[]) {
  if (!native) return;
  safe((m) => {
    for (let code = 0; code < SLOTS * 10; code++) m.cancelLock(code);
    list.slice(0, SLOTS).forEach((s, slot) => {
      if (!s.enabled) return;
      const [hh, mm] = s.time.split(':').map(Number);
      for (let d = 0; d < 7; d++) {
        const at = new Date();
        at.setDate(at.getDate() + d);
        at.setHours(hh, mm, 0, 0);
        if (at.getTime() <= Date.now() || (s.days.length && !s.days.includes(at.getDay()))) continue;
        m.scheduleLock(slot * 10 + d, at.getTime(), Math.min(MAX_LOCK_MINUTES, s.minutes));
      }
    });
  }, undefined);
}

/* ───────── hourly question card ───────── */
// Everything the phone needs to ask by itself while the app is closed: the bank of questions, the labels
// on the card and the timer, and how many hours apart to ask.
export type HourlyCard = {
  title: string; muse: MuseQuestion[]; goal?: string; every: number; tone: string; pause?: string[];
  hint: string; writeLabel: string; saveLabel: string; voiceLabel: string; okLabel: string; minutes: string;
  timerAsk: string; timerTitle: string; timerBody: string; timerOn: string; timerDone: string; timerDoneBody: string;
};
export type HourlyAnswered = { date: string; time: string; answers: { q: string; a: string }[]; insight?: string; thought?: boolean };
export const hourlyCardAvailable = !!native && typeof native.setHourly === 'function';
export const setHourlyCard = (enabled: boolean, fromHour: number, toHour: number, card: HourlyCard) =>
  safe((m) => (m.setHourly(enabled, fromHour, toHour, JSON.stringify(card)), true), false);
export const showHourlyCard = () => safe((m) => (m.showHourly(), true), false);
export const takeHourlyAnswers = (): HourlyAnswered[] =>
  safe((m) => (typeof m.takeHourly === 'function' ? JSON.parse(m.takeHourly() || '[]') : []), []);
export const closeHourly = () => safe((m) => m.closeHourly?.(), undefined);
export const currentMuse = () => safe((m) => { const s = m.currentMuse?.(); return s ? (JSON.parse(s) as { q: string; time: string }) : null; }, null);

/* ───────── focus timer ───────── */
export const focusAvailable = !!native && typeof native.startFocus === 'function';
export const startFocus = (minutes: number) => safe((m) => m.startFocus?.(minutes), undefined);
export const stopFocus = () => safe((m) => m.stopFocus?.(), undefined);
export const focusEndsAt = () => safe((m) => m.focusEndsAt?.() ?? 0, 0);

/* ───────── what the phone allows in the background ───────── */
export type Health = {
  maker: string; model: string; sdk: number; battery: boolean; overlay: boolean; exact: boolean; notify: boolean; fullScreen: boolean;
  autostart: boolean; running: boolean; enabled: boolean; nextAt: number; lastFired: number; serviceError: string;
};
export type HealthPage = 'battery' | 'overlay' | 'exact' | 'fullScreen' | 'notify' | 'autostart';
export const phoneHealth = () => safe((m) => (m.health ? (JSON.parse(m.health()) as Health) : null), null);
export const openHealth = (what: HealthPage) => safe((m) => m.openHealth?.(what) ?? false, false);

export const alarmWalking = (on: boolean) => safe((m) => m.alarmWalking?.(on), undefined);
// what the service reads when an alarm goes off: its vibration, its climb, its lines
const sendOptions = (m: PhoneLockNative, alarms: Alarm[]) =>
  m.setAlarmOptions?.(JSON.stringify(Object.fromEntries(alarms.map((a) => [a.id, { vibe: a.vibrateOnly && a.vibe === 'off' ? 'max' : a.vibe ?? 'max', silent: !!a.vibrateOnly, volume: Math.min(100, Math.max(5, a.volume ?? 100)), rise: !!a.rise, say: !!a.say, lines: wakeLines() }]))));
export const duckAlarm = (on: boolean) => safe((m) => m.duckAlarm?.(on), undefined);

/* ───────── ringing alarm ───────── */

// The alarm rings from an Android service on the alarm stream: it keeps going with the screen locked.
export const nativeAlarmAvailable = !!native && typeof native.scheduleAlarm === 'function';
// what the service is asked to play: the phone tone's address, or the name of a built-in siren
export const alarmSoundSpec = (a: Pick<Alarm, 'sound' | 'tone'>) => a.tone?.uri ?? `alarm_${a.sound}`;

// Books every enabled alarm for the coming week (re-run whenever the app opens).
export function syncNativeAlarms(alarms: Alarm[]) {
  safe((m) => {
    m.clearAlarms();
    sendOptions(m, alarms);
    alarms.filter((a) => a.enabled).slice(0, 20).forEach((a, slot) => {
      const [hh, mm] = a.time.split(':').map(Number);
      for (let d = 0; d < 7; d++) {
        const at = new Date();
        at.setDate(at.getDate() + d);
        at.setHours(hh, mm, 0, 0);
        if (at.getTime() <= Date.now() || (a.days.length && !a.days.includes(at.getDay()))) continue;
        m.scheduleAlarm(slot * 10 + d, at.getTime(), a.id, alarmSoundSpec(a), a.label ?? a.time);
      }
    });
  }, undefined);
}

export const startRinging = (a: Alarm, all: Alarm[]) =>
  safe((m) => {
    sendOptions(m, [...all.filter((x) => x.id !== a.id), a]);
    m.startRinging(a.id, alarmSoundSpec(a), a.label ?? a.time);
  }, undefined);
export const stopRinging = () => safe((m) => m.stopRinging(), undefined);
export const ringingAlarmId = () => safe((m) => m.ringingId(), '');
export const pickRingtone = async (current = '') => (native ? native.pickRingtone(current).catch((e) => (logError('ringtone', e), null)) : null);

/* ───────── spoken reminders and the live capsule ───────── */
export type Nudge = { at: number; title: string; body: string; url?: string };
export const nudgesAvailable = !!native && typeof native.scheduleNudges === 'function';
export const scheduleNudges = (list: Nudge[]) => safe((m) => (m.scheduleNudges?.(JSON.stringify(list)), true), false);
export const setNativeTone = (tone: string) => safe((m) => m.setReminderTone?.(tone), undefined);
export const setSpeakAloud = (on: boolean) => safe((m) => m.setSpeak?.(on), undefined);
export const speakNative = (text: string) => safe((m) => m.speak?.(text), undefined);
export const showLive = (title: string, text: string, endAt: number, url = 'hayati://day') => safe((m) => m.showLive?.(title, text, endAt, url), undefined);
export const clearLive = () => safe((m) => m.clearLive?.(), undefined);

/* ───────── home-screen widget ───────── */
export type WidgetData = { header: string; empty: string; items: { id: string; title: string; time?: string; done: boolean }[] };
export const setWidget = (d: WidgetData) => safe((m) => m.setWidget?.(JSON.stringify(d)), undefined);
export const takeWidgetDone = (): string[] => safe((m) => (typeof m.takeWidgetDone === 'function' ? JSON.parse(m.takeWidgetDone() || '[]') : []), []);

/* ───────── hourly card over other apps ───────── */
// The card that sits on top of whatever is open until the hour's questions are answered.
export const overlayAvailable = !!native && typeof native.canOverlay === 'function';
export const overlayAllowed = () => safe((m) => m.canOverlay?.() ?? false, false);
export const requestOverlay = () => safe((m) => m.requestOverlay?.(), undefined);
export const overlayWanted = () => safe((m) => m.overlayWanted?.() ?? true, true);
export const setOverlayWanted = (on: boolean) => safe((m) => m.setOverlay?.(on), undefined);

// Pushes calendar changes to Google now rather than at the phone's next routine sync.
export const syncCalendarNow = (account: string) => safe((m) => m.syncCalendar?.(account) ?? false, false);
