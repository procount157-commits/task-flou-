import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLang, useTheme } from '@/ctx/Lang';
import { kv, useKV } from '@/lib/db';
import type { Translations } from '@/lib/i18n';
import { SPRING, Tap } from '@/ui/motion';
import { Text } from '@/ui/text';

export type NavItem = { key: string; path: string; route: string; icon: keyof typeof Ionicons.glyphMap; label: (t: Translations) => string };

// Every screen that can sit in the bottom bar.
export const NAV_CATALOG: NavItem[] = [
  { key: 'tasks', path: '/', route: 'index', icon: 'checkbox-outline', label: (t) => t.nav.tasks },
  { key: 'day', path: '/day', route: 'day', icon: 'time-outline', label: (t) => t.day.title },
  { key: 'calendar', path: '/calendar', route: 'calendar', icon: 'calendar-outline', label: (t) => t.nav.calendar },
  { key: 'checkin', path: '/checkin', route: 'checkin', icon: 'mic-outline', label: (t) => t.checkin.tab },
  { key: 'ai', path: '/ai-coach', route: 'ai-coach', icon: 'sparkles-outline', label: (t) => t.nav.aiCoach },
  { key: 'plan', path: '/plan', route: 'plan', icon: 'rocket-outline', label: (t) => t.plan.title },
  { key: 'habits', path: '/habits', route: 'habits', icon: 'flame-outline', label: (t) => t.nav.habits },
  { key: 'matrix', path: '/matrix', route: 'matrix', icon: 'grid-outline', label: (t) => t.tasks.matrix },
  { key: 'focus', path: '/pomodoro', route: 'pomodoro', icon: 'timer-outline', label: (t) => t.nav.focus },
  { key: 'goals', path: '/roadmap', route: 'roadmap', icon: 'trophy-outline', label: (t) => t.nav.goals },
  { key: 'review', path: '/review', route: 'review', icon: 'clipboard-outline', label: (t) => t.review.title },
  { key: 'dashboard', path: '/dashboard', route: 'dashboard', icon: 'home-outline', label: (t) => t.nav.dashboard },
  { key: 'journal', path: '/journal', route: 'journal', icon: 'book-outline', label: (t) => t.nav.journal },
  { key: 'analytics', path: '/analytics', route: 'analytics', icon: 'stats-chart-outline', label: (t) => t.nav.analytics },
  { key: 'progress', path: '/progress', route: 'progress', icon: 'trending-up-outline', label: (t) => t.nav.progress },
  { key: 'finance', path: '/finance', route: 'finance', icon: 'wallet-outline', label: (t) => t.nav.finance },
  { key: 'learning', path: '/learning', route: 'learning', icon: 'school-outline', label: (t) => t.nav.learning },
  { key: 'content', path: '/content', route: 'content', icon: 'phone-portrait-outline', label: (t) => t.nav.content },
  { key: 'brainstorm', path: '/brainstorm', route: 'brainstorm', icon: 'bulb-outline', label: (t) => t.nav.brainstorm },
  { key: 'kolb', path: '/kolb', route: 'kolb', icon: 'sync-outline', label: (t) => t.nav.kolb },
  { key: 'alarm', path: '/alarm', route: 'alarm', icon: 'alarm-outline', label: (t) => t.alarm.title },
  { key: 'lock', path: '/lock', route: 'lock', icon: 'lock-closed-outline', label: (t) => t.lock.title },
  { key: 'motivation', path: '/motivation', route: 'motivation', icon: 'mail-outline', label: (t) => t.nav.motivation },
  { key: 'search', path: '/search', route: 'search', icon: 'search-outline', label: (t) => t.search.title },
  { key: 'settings', path: '/profile-settings', route: 'profile-settings', icon: 'settings-outline', label: (t) => t.nav.settings },
];
// Five places: Today, Tasks, Goals, Journal + More. Everything else lives in More (and can be pinned by long-press).
export const NAV_DEFAULT = ['day', 'tasks', 'goals', 'journal'];
const NAV_WAS = ['day', 'tasks', 'goals', 'calendar'];
export const NAV_VERSION = 3;

// The highlight behind the current place: one pill that travels, so the eye follows where it went.
function Pill({ at, places, rtl, color }: { at: number; places: number; rtl: boolean; color: string }) {
  const { width } = useWindowDimensions();
  const cell = width / places;
  const x = useSharedValue(Math.max(0, at));
  const seen = useSharedValue(at < 0 ? 0 : 1);
  React.useEffect(() => {
    // a screen that is not in the bar lights nothing
    seen.value = withTiming(at < 0 ? 0 : 1, { duration: 160 });
    if (at >= 0) x.value = withSpring(at, SPRING);
  }, [at, x, seen]);
  const s = useAnimatedStyle(() => ({ opacity: seen.value, transform: [{ translateX: (rtl ? -1 : 1) * x.value * cell }] }), [cell, rtl]);
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 7, [rtl ? 'right' : 'left']: cell / 2 - 26, width: 52, height: 28, borderRadius: 14, backgroundColor: color }, s]} />;
}

type BarProps = { state: { index: number; routes: { name: string }[] } };

// The bottom bar: the user's own screens in their own order, scrolling sideways when they do not fit,
// with "More" pinned at the end. Long-press anywhere on it to edit.
export function NavBar({ state }: BarProps) {
  const c = useTheme();
  const { t, dir } = useLang();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [keys] = useKV<string[]>('navbar', NAV_DEFAULT);
  // A new default layout replaces the old one once; a bar the user arranged themselves stays. Read from
  // storage, not from the hook: before loading the hook shows the fallback, which looked like an old
  // version and reset the user's bar on every launch.
  React.useEffect(() => {
    (async () => {
      const v = await kv.get<number>('navbar:v', 0);
      if (v >= NAV_VERSION) return;
      const saved = await kv.get<string[]>('navbar', NAV_WAS);
      if (v < 2 || saved.join() === NAV_WAS.join()) await kv.set('navbar', NAV_DEFAULT);
      await kv.set('navbar:v', NAV_VERSION);
    })();
  }, []);
  const active = state.routes[state.index]?.name;
  const items = keys.map((k) => NAV_CATALOG.find((x) => x.key === k)).filter((x): x is NavItem => !!x);

  const places = items.length + 1;
  const at = active === 'more' || active === 'navbar' ? items.length : items.findIndex((x) => x.route === active);
  const tab = (key: string, icon: keyof typeof Ionicons.glyphMap, label: string, on: boolean, go: () => void, width?: number) => (
    <Tap key={key} onPress={go} feel="tick" give={0.9} onLongPress={() => router.push('/navbar')} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label}
      style={{ ...(width ? { width } : { flex: 1 }), alignItems: 'center', paddingTop: 7, paddingBottom: 5, gap: 2 }}>
      <View style={{ paddingHorizontal: 14, paddingVertical: 3, borderRadius: 14, backgroundColor: on && items.length > 4 ? c.soft : 'transparent' }}>
        <Ionicons name={on ? (icon.replace('-outline', '') as typeof icon) : icon} size={22} color={on ? c.primary : c.muted} />
      </View>
      <Text numberOfLines={1} style={{ fontSize: 10, color: on ? c.primary : c.muted, fontWeight: on ? '700' : '400' }}>{label}</Text>
    </Tap>
  );

  return (
    <View style={{ flexDirection: 'row', direction: dir, backgroundColor: c.card, borderTopWidth: 1, borderColor: c.border, paddingBottom: insets.bottom }}>
      {items.length <= 4 ? <Pill at={at} places={places} rtl={dir === 'rtl'} color={c.soft} /> : null}
      {/* up to five places share the width evenly; a longer custom bar scrolls sideways */}
      {items.length <= 4 ? (
        <View style={{ flex: items.length, flexDirection: 'row' }}>
          {items.map((x) => tab(x.key, x.icon, x.label(t), active === x.route, () => router.navigate(x.path as any)))}
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'space-around' }}>
          {items.map((x) => tab(x.key, x.icon, x.label(t), active === x.route, () => router.navigate(x.path as any), 70))}
        </ScrollView>
      )}
      {items.length <= 4 ? null : <View style={{ width: 1, backgroundColor: c.border, marginVertical: 8 }} />}
      <View style={{ flex: items.length <= 4 ? 1 : undefined, width: items.length <= 4 ? undefined : 70 }}>{tab('more', 'apps-outline', t.nav.more, active === 'more' || active === 'navbar', () => router.navigate('/more'))}</View>
    </View>
  );
}
