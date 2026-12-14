import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { useAuth } from '@/ctx/Auth';
import { useLang, useTheme, useThemeCtl } from '@/ctx/Lang';
import { kv } from '@/lib/db';
import { NAV_CATALOG, NAV_DEFAULT } from '@/ui/NavBar';
import { type IconName, ListGroup, ListRow, ShortcutGrid } from '@/ui/list';
import { Screen } from '@/ui/kit';

type Item = { label: string; path: string; icon: IconName; sub?: string };


export default function More() {
  const c = useTheme();
  const { t } = useLang();
  const { isDark, toggleTheme } = useThemeCtl();
  const { toggleLang } = useLang();
  const { logout } = useAuth();
  const router = useRouter();
  const m = t.moreMenu;
  // what is already in the bottom bar is one tap away, so it is not listed twice
  const [pinned, setPinned] = useState<string[]>(NAV_DEFAULT);
  useEffect(() => {
    kv.get<string[]>('navbar', NAV_DEFAULT).then(setPinned).catch(() => {});
  }, []);
  const inBar = new Set(pinned.map((k) => NAV_CATALOG.find((n) => n.key === k)?.path));

  const groups: { title: string; items: Item[] }[] = [
    { title: m.plan, items: [
      { label: t.plan.title, path: '/plan', icon: 'sparkles', sub: m.planSub },
      { label: t.day.title, path: '/day', icon: 'time' },
      { label: t.nav.goals, path: '/roadmap', icon: 'trophy' },
      { label: t.nav.habits, path: '/habits', icon: 'flame', sub: m.habitsSub },
      { label: t.tasks.matrix, path: '/matrix', icon: 'grid', sub: m.matrixSub },
      { label: t.review.title, path: '/review', icon: 'clipboard', sub: m.reviewSub },
      { label: t.nav.dashboard, path: '/dashboard', icon: 'home' },
      { label: t.search.title, path: '/search', icon: 'search' },
    ] },
    { title: m.wake, items: [
      { label: t.alarm.title, path: '/alarm', icon: 'alarm', sub: m.alarmSub },
      { label: t.lock.title, path: '/lock', icon: 'lock-closed', sub: m.lockSub },
      { label: t.phone.title, path: '/phone', icon: 'phone-portrait', sub: m.phoneSub },
    ] },
    { title: m.grow, items: [
      { label: t.nav.journal, path: '/journal', icon: 'book' },
      { label: t.nav.analytics, path: '/analytics', icon: 'stats-chart' },
      { label: t.nav.progress, path: '/progress', icon: 'trending-up' },
      { label: t.nav.kolb, path: '/kolb', icon: 'sync' },
      { label: t.nav.brainstorm, path: '/brainstorm', icon: 'bulb' },
      { label: t.nav.learning, path: '/learning', icon: 'school' },
    ] },
    { title: m.life, items: [
      { label: t.nav.finance, path: '/finance', icon: 'wallet' },
      { label: t.nav.content, path: '/content', icon: 'albums' },
      { label: t.nav.motivation, path: '/motivation', icon: 'mail' },
    ] },
  ];
  const app: Item[] = [
    { label: t.nav.settings, path: '/profile-settings', icon: 'settings' },
    { label: t.navbar.title, path: '/navbar', icon: 'options' },
    { label: t.diag.title, path: '/check', icon: 'pulse', sub: m.checkSub },
    { label: t.nav.invite, path: '/invite', icon: 'people' },
    { label: t.nav.pricing, path: '/pricing', icon: 'card' },
  ];
  const go = (x: Item) => <ListRow key={x.path} title={x.label} sub={x.sub} icon={x.icon} onPress={() => router.push(x.path as any)} />;
  const value = (s: string) => <Text style={{ fontSize: 14, color: c.muted }}>{s}</Text>;

  return (
    <Screen>
      {/* the first shelf is a grid of shortcuts; the rest are plain lists */}
      <ShortcutGrid items={groups[0].items.filter((x) => !inBar.has(x.path)).map((x) => ({ label: x.label, icon: x.icon, onPress: () => router.push(x.path as any) }))} />
      {groups.slice(1).map((g) => {
        const items = g.items.filter((x) => !inBar.has(x.path));
        return items.length ? <ListGroup key={g.title} title={g.title}>{items.map(go)}</ListGroup> : null;
      })}
      <ListGroup title={m.app}>
        {app.map(go)}
        <ListRow title={m.lang} icon="language" onPress={toggleLang} end={value(m.langNow)} />
        <ListRow title={t.c.darkMode} icon={isDark ? 'moon' : 'sunny'} onPress={toggleTheme} end={value(isDark ? m.dark : m.light)} />
      </ListGroup>
      <ListGroup>
        <ListRow title={t.c.logout} icon="log-out" danger onPress={logout} end={null} />
      </ListGroup>
    </Screen>
  );
}
