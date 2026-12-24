import { Ionicons } from '@expo/vector-icons';
import { DarkTheme, DefaultTheme, ThemeProvider as NavThemeProvider, useRouter } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { Cairo_400Regular } from '@expo-google-fonts/cairo/400Regular';
import { Cairo_600SemiBold } from '@expo-google-fonts/cairo/600SemiBold';
import { Cairo_700Bold } from '@expo-google-fonts/cairo/700Bold';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { AppState, Platform, Pressable, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthProvider, ProfileProvider, useAuth, useProfile } from '@/ctx/Auth';
import { LangProvider, ThemeProvider, useDesk, useLang, useTheme, useThemeCtl } from '@/ctx/Lang';
import { PomodoroProvider } from '@/ctx/Pomodoro';
import { today } from '@/lib/dates';
import { db, kv, preload, useEntity, useKV } from '@/lib/db';
import { addThought } from '@/lib/journal';
import { POINTS, addPoints, sortTasks } from '@/lib/logic';
import { hourlyCard, refreshMuse } from '@/lib/muse';
import { refreshNudges } from '@/lib/nudges';
import { autoSyncTask, pullCalendarChanges } from '@/lib/devicecal';
import { LockSchedule, hourlyCardAvailable, ringingAlarmId, setWidget, syncLockSchedules, takeHourlyAnswers, takeWidgetDone } from '@/lib/phonelock';
import { installGlobalErrorLog, logError } from '@/lib/errlog';
import { CHECKIN_DEFAULTS, CheckinSettings, initNotifications, onNotificationOpen, scheduleAlarms, scheduleCheckins, syncReminders } from '@/lib/notify';
import type { Alarm } from '@/lib/types';
import { CalendarSetup } from '@/screens/CalendarSetup';
import { IntentionModal, Landing, Login, Onboarding } from '@/screens/Entry';
import { Loading } from '@/ui/kit';
import { FloatingMic } from '@/ui/FloatingMic';
import { NAV_CATALOG, NAV_DEFAULT, NavBar } from '@/ui/NavBar';
import { CelebrationProvider, UndoProvider } from '@/ui/shared';
import { Text } from '@/ui/text';
import { DeskHeader, DeskTitle, WebSidebar } from '@/ui/WebSidebar';

SplashScreen.preventAutoHideAsync().catch(() => {});
installGlobalErrorLog();
const NO_ALARMS: Alarm[] = [];

// Keeps habit and high-priority-task reminders, and the home-screen widget, in step with the data.
function ReminderSync() {
  const { t } = useLang();
  const habits = useEntity('Habit').items;
  const tasks = useEntity('DailyTask').items;
  useEffect(() => {
    const id = setTimeout(() => {
      const day = today();
      const items = sortTasks(tasks.filter((x) => x.date === day && !x.parent_id)).slice(0, 5).map((x) => ({ id: x.id, title: x.title, time: x.time, done: !!x.completed }));
      setWidget({ header: t.widget.header, empty: t.widget.empty, items });
    }, 1500);
    return () => clearTimeout(id);
  }, [tasks, t]);
  useEffect(() => {
    const id = setTimeout(() => syncReminders(habits, tasks, { habit: t.notif.habit, task: t.notif.highTask }), 8000);
    return () => clearTimeout(id);
  }, [habits, tasks, t]);
  return null;
}

const TABS: { name: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { name: 'index', icon: 'checkbox-outline' },
  { name: 'calendar', icon: 'calendar-outline' },
  { name: 'checkin', icon: 'mic-outline' },
  { name: 'ai-coach', icon: 'sparkles-outline' },
  { name: 'pomodoro', icon: 'timer-outline' },
  { name: 'more', icon: 'apps-outline' },
];
const HIDDEN = ['phone', 'search', 'goal', 'roadmap', 'review', 'day', 'navbar', 'plan', 'interview', 'dashboard', 'today', 'matrix', 'habits', 'alarm', 'lock', 'check', 'journal', 'progress', 'analytics', 'motivation', 'brainstorm', 'kolb', 'finance', 'invite', 'pricing', 'content', 'learning', 'goals/[level]', 'profile-settings', 'join', 'explore', 'pages', 'database'];

function AppTabs() {
  const c = useTheme();
  const { t, dir } = useLang();
  const router = useRouter();
  const rtl = dir === 'rtl';
  // a screen pinned to the bottom bar is a top-level place, so it gets no back arrow
  const [pinned] = useKV<string[]>('navbar', NAV_DEFAULT);
  const top = new Set(pinned.map((k) => NAV_CATALOG.find((x) => x.key === k)?.route));
  const titles: Record<string, string> = {
    index: t.nav.tasks, calendar: t.nav.calendar, 'ai-coach': t.nav.aiCoach, pomodoro: t.nav.focus, habits: t.nav.habits, more: t.nav.more,
    phone: t.phone.title, search: t.search.title, goal: t.nav.goals, roadmap: t.roadmap.title, review: t.review.title, day: t.day.title, navbar: t.navbar.title, plan: t.plan.title, interview: t.plan.interview, dashboard: t.nav.dashboard, matrix: t.tasks.matrix, checkin: t.checkin.tab, alarm: t.alarm.title, lock: t.lock.title, check: t.diag.title, journal: t.nav.journal, progress: t.nav.progress,
    analytics: t.nav.analytics, motivation: t.nav.motivation, brainstorm: t.nav.brainstorm, kolb: t.nav.kolb, finance: t.nav.finance, invite: t.nav.invite,
    pricing: t.nav.pricing, content: t.nav.content, learning: t.nav.learning, 'goals/[level]': t.nav.goals, 'profile-settings': t.nav.settings, pages: t.pages.title, database: t.db.title,
  };
  const back = () => (
    <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate('/more'))} hitSlop={10} accessibilityRole="button" accessibilityLabel={t.c.back} style={{ paddingHorizontal: 16 }}>
      <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={c.text} />
    </Pressable>
  );
  // the web on a wide window is a desktop workspace: a sidebar instead of the bottom bar, a breadcrumb instead of the large title
  const desk = useDesk();
  return (
    <View style={{ flex: 1, flexDirection: 'row', direction: dir, backgroundColor: c.bg }}>
    {desk ? <WebSidebar /> : null}
    <View style={{ flex: 1 }}>
    <Tabs
      tabBar={(props) => (desk ? null : <NavBar state={props.state} />)}
      screenOptions={({ route }) => {
        const inner = HIDDEN.includes(route.name) && !top.has(route.name);
        return {
          title: titles[route.name] ?? t.appName,
          headerTitleAlign: 'center',
          headerStyle: { backgroundColor: c.bg },
          // a large title under a slim bar, the way a well-made phone app opens each place
          header: ({ options }) => (desk
            ? <View><DeskHeader title={String(options.title ?? '')} />{['pages', 'ai-coach'].includes(route.name) ? null : <DeskTitle title={String(options.title ?? '')} />}</View>
            : <LargeHeader title={String(options.title ?? '')} back={inner} />),
          headerTintColor: c.text,
          headerShadowVisible: false,
          // the header is physical, so the back arrow moves to the reading-start side by hand
          headerLeft: inner && !rtl ? back : () => null,
          headerRight: inner && rtl ? back : undefined,
          tabBarActiveTintColor: c.primary,
          tabBarInactiveTintColor: c.muted,
          tabBarStyle: { backgroundColor: c.card, borderTopColor: c.border, direction: dir },
          tabBarLabelStyle: { fontSize: 10, fontFamily: rtl ? 'Cairo_600SemiBold' : undefined },
          headerTitleStyle: { fontFamily: rtl ? 'Cairo_700Bold' : undefined },
          sceneStyle: { backgroundColor: c.bg },
          // a short cross-fade between places, and screens out of sight stop redrawing with every change
          animation: 'fade',
          freezeOnBlur: true,
        };
      }}>
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{ headerShown: tab.name !== 'index', tabBarIcon: ({ color, size }) => <Ionicons name={tab.icon} size={size} color={color} /> }} />
      ))}
      {HIDDEN.map((name) => <Tabs.Screen key={name} name={name} options={{ href: null }} />)}
    </Tabs>
    </View>
    </View>
  );
}

function LargeHeader({ title, back }: { title: string; back: boolean }) {
  const c = useTheme();
  const { dir, t } = useLang();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const rtl = dir === 'rtl';
  return (
    <View style={{ backgroundColor: c.bg, paddingTop: insets.top + (back ? 4 : 14), paddingHorizontal: 16, paddingBottom: 6, direction: dir }}>
      {back ? (
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate('/more'))} hitSlop={12} accessibilityRole="button" accessibilityLabel={t.c.back}
          style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', paddingVertical: 6, gap: 2 }}>
          <Ionicons name={rtl ? 'chevron-forward' : 'chevron-back'} size={24} color={c.primary} />
          <Text style={{ color: c.primary, fontSize: 16 }}>{t.c.back}</Text>
        </Pressable>
      ) : null}
      <Text numberOfLines={1} style={{ color: c.text, fontSize: 32, fontWeight: '700', letterSpacing: -0.3, textAlign: rtl ? 'right' : 'left', writingDirection: dir }}>{title}</Text>
    </View>
  );
}

// Re-books check-ins and alarms when the app opens, and follows a tapped notification to its screen.
function Background() {
  const { t, lang } = useLang();
  const router = useRouter();
  const [alarms] = useKV<Alarm[]>('alarms', NO_ALARMS);
  const [checkin] = useKV<CheckinSettings>('checkin', CHECKIN_DEFAULTS);
  useEffect(() => onNotificationOpen((url) => router.navigate(url as any)), [router]);
  // however the app is opened, a ringing alarm takes over the screen, and sessions answered in the
  // notification bar are filed in the check-in history
  useEffect(() => {
    const check = () => {
      // tasks ticked on the home-screen widget while the app was closed
      for (const id of takeWidgetDone())
        db.list('DailyTask').then(async (all) => {
          const x = all.find((k) => k.id === id);
          if (!x) return;
          await db.update('DailyTask', id, { completed: !x.completed });
          await addPoints((x.completed ? -1 : 1) * POINTS[x.priority ?? 'medium']);
          autoSyncTask(id);
        }).catch((e) => logError('widget', e));
      for (const h of takeHourlyAnswers()) {
        // a thought written on the hour's card belongs to that day's journal
        if (h.thought) {
          const a = h.answers[0];
          if (a?.a) addThought(h.date, { time: h.time, text: a.a, q: a.q, source: 'hour' }).catch((e) => logError('thought-import', e));
          continue;
        }
        const dialog = [
          ...h.answers.flatMap((x) => [{ role: 'ai' as const, text: x.q }, { role: 'me' as const, text: x.a }]),
          ...(h.insight ? [{ role: 'ai' as const, text: h.insight }] : []),
        ];
        db.create('ActivityLog', { date: h.date, time: h.time, text: h.answers[0]?.a ?? '', dialog }).catch((e) => logError('hourly-import', e));
      }
      const id = ringingAlarmId();
      if (id) router.navigate(`/alarm?ring=${id}` as any);
      // moves and renames made in Google Calendar come back into the tasks
      pullCalendarChanges().catch(() => {});
    };
    check();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && check());
    return () => sub.remove();
  }, [router]);
  useEffect(() => {
    // well after launch, and only when the bookings would actually differ from what is already scheduled
    const id = setTimeout(async () => {
      const alarmSig = JSON.stringify([today(), alarms]);
      const card = await hourlyCard(t, lang, checkin.every, checkin.tone);
      const checkinSig = JSON.stringify(['muse-v1', checkin, card]);
      // the signature is only stored once the booking really happened, so a refused permission is retried
      if ((await kv.get('sched:alarms', '')) !== alarmSig && (await scheduleAlarms(alarms, t.alarm.ringing))) await kv.set('sched:alarms', alarmSig);
      // on Android it is re-armed on every launch: battery savers drop what was booked before
      if ((hourlyCardAvailable || (await kv.get('sched:checkin', '')) !== checkinSig) && (await scheduleCheckins(checkin, card))) await kv.set('sched:checkin', checkinSig);
      // the questions about the user's own goals come from the network, so they join after the booking is safe
      if (checkin.enabled) refreshMuse(lang).then(async (fresh) => fresh && scheduleCheckins(checkin, await hourlyCard(t, lang, checkin.every, checkin.tone))).catch((e) => logError('muse', e));
      syncLockSchedules(await kv.get<LockSchedule[]>('lock:schedules', []));
      // the week of goal reminders, the morning brief and the review, rewritten once a day
      refreshNudges(t, lang).catch((e) => logError('nudges', e));
    }, 6000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarms.length, checkin.enabled]);
  return null;
}

function Gate() {
  const c = useTheme();
  const { isDark } = useThemeCtl();
  const { user, isLoadingAuth, showLogin } = useAuth();
  const { loadingProfile, onboardingComplete } = useProfile();
  const loading = isLoadingAuth || (!!user && loadingProfile);

  useEffect(() => {
    if (!loading) SplashScreen.hideAsync().catch(() => {});
  }, [loading]);
  useEffect(() => {
    if (!user || !onboardingComplete) return;
    initNotifications();
    const id = setTimeout(() => preload(['DailyTask', 'Goal', 'Habit', 'HabitLog', 'ActivityLog', 'JournalEntry', 'PomodoroSession', 'Transaction', 'Reward']), 400);
    return () => clearTimeout(id);
  }, [user, onboardingComplete]);

  let body: React.ReactNode;
  if (loading) body = <View style={{ flex: 1, justifyContent: 'center', backgroundColor: c.bg }}><Loading /></View>;
  else if (!user) body = showLogin ? <Login /> : <Landing />;
  else if (!onboardingComplete) body = <Onboarding />;
  else
    body = (
      // the navigator stays in physical layout (it positions the drawer itself); each screen sets its own reading direction
      <View style={{ flex: 1 }}>
        <AppTabs />
        <Background />
        <FloatingMic />
        <IntentionModal />
        <CalendarSetup />
        <ReminderSync />
      </View>
    );

  const nav = isDark ? DarkTheme : DefaultTheme;
  return (
    <NavThemeProvider value={{ ...nav, colors: { ...nav.colors, background: c.bg, card: c.card, text: c.text, border: c.border, primary: c.primary } }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <CelebrationProvider><UndoProvider>{body}</UndoProvider></CelebrationProvider>
    </NavThemeProvider>
  );
}

export default function RootLayout() {
  // On the phone Cairo is built into the app, so nothing waits for it; only the web has to fetch it first.
  const [fontsLoaded, fontError] = useFonts({ Cairo_400Regular, Cairo_600SemiBold, Cairo_700Bold });
  if (Platform.OS === 'web' && !fontsLoaded && !fontError) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <LangProvider>
          <ThemeProvider>
            <AuthProvider>
              <ProfileProvider>
                <PomodoroProvider>
                  <Gate />
                </PomodoroProvider>
              </ProfileProvider>
            </AuthProvider>
          </ThemeProvider>
        </LangProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
