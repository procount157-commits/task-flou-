import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';

import { useAuth } from '@/ctx/Auth';
import { useLang, useTheme, useThemeCtl } from '@/ctx/Lang';
import { kv } from '@/lib/db';
import { NAV_CATALOG, NAV_DEFAULT } from '@/ui/NavBar';
import { type IconName, ListGroup, ListRow } from '@/ui/list';
import { Screen } from '@/ui/kit';

type Item = { label: string; path: string; icon: IconName; color: string; sub?: string };

// Each group keeps one hue family, so the eye finds a place by its colour before reading.
const HUE = { blue: '#4c6ef5', violet: '#7950f2', teal: '#12b886', orange: '#f76707', red: '#f03e3e', amber: '#f59f00', cyan: '#1098ad', grape: '#ae3ec9', green: '#37b24d', gray: '#868e96', pink: '#e64980', indigo: '#5c7cfa' };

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
      { label: t.plan.title, path: '/plan', icon: 'sparkles', color: HUE.violet, sub: m.planSub },
      { label: t.day.title, path: '/day', icon: 'time', color: HUE.blue },
      { label: t.nav.goals, path: '/roadmap', icon: 'trophy', color: HUE.amber },
      { label: t.nav.habits, path: '/habits', icon: 'flame', color: HUE.red, sub: m.habitsSub },
      { label: t.tasks.matrix, path: '/matrix', icon: 'grid', color: HUE.orange, sub: m.matrixSub },
      { label: t.review.title, path: '/review', icon: 'clipboard', color: HUE.teal, sub: m.reviewSub },
      { label: t.nav.dashboard, path: '/dashboard', icon: 'home', color: HUE.indigo },
      { label: t.search.title, path: '/search', icon: 'search', color: HUE.gray },
    ] },
    { title: m.wake, items: [
      { label: t.alarm.title, path: '/alarm', icon: 'alarm', color: HUE.amber, sub: m.alarmSub },
      { label: t.lock.title, path: '/lock', icon: 'lock-closed', color: HUE.grape, sub: m.lockSub },
      { label: t.phone.title, path: '/phone', icon: 'phone-portrait', color: HUE.cyan, sub: m.phoneSub },
    ] },
    { title: m.grow, items: [
      { label: t.nav.journal, path: '/journal', icon: 'book', color: HUE.pink },
      { label: t.nav.analytics, path: '/analytics', icon: 'stats-chart', color: HUE.blue },
      { label: t.nav.progress, path: '/progress', icon: 'trending-up', color: HUE.green },
      { label: t.nav.kolb, path: '/kolb', icon: 'sync', color: HUE.teal },
      { label: t.nav.brainstorm, path: '/brainstorm', icon: 'bulb', color: HUE.amber },
      { label: t.nav.learning, path: '/learning', icon: 'school', color: HUE.violet },
    ] },
    { title: m.life, items: [
      { label: t.nav.finance, path: '/finance', icon: 'wallet', color: HUE.green },
      { label: t.nav.content, path: '/content', icon: 'albums', color: HUE.cyan },
      { label: t.nav.motivation, path: '/motivation', icon: 'mail', color: HUE.orange },
    ] },
  ];
  const app: Item[] = [
    { label: t.nav.settings, path: '/profile-settings', icon: 'settings', color: HUE.gray },
    { label: t.navbar.title, path: '/navbar', icon: 'options', color: HUE.indigo },
    { label: t.diag.title, path: '/check', icon: 'pulse', color: HUE.red, sub: m.checkSub },
    { label: t.nav.invite, path: '/invite', icon: 'people', color: HUE.teal },
    { label: t.nav.pricing, path: '/pricing', icon: 'card', color: HUE.violet },
  ];
  const go = (x: Item) => <ListRow key={x.path} title={x.label} sub={x.sub} icon={x.icon} color={x.color} onPress={() => router.push(x.path as any)} />;
  const value = (s: string) => <Text style={{ fontSize: 14, color: c.muted }}>{s}</Text>;

  return (
    <Screen>
      {groups.map((g) => {
        const items = g.items.filter((x) => !inBar.has(x.path));
        return items.length ? <ListGroup key={g.title} title={g.title}>{items.map(go)}</ListGroup> : null;
      })}
      <ListGroup title={m.app}>
        {app.map(go)}
        <ListRow title={m.lang} icon="language" color={HUE.blue} onPress={toggleLang} end={value(m.langNow)} />
        <ListRow title={t.c.darkMode} icon={isDark ? 'moon' : 'sunny'} color={HUE.indigo} onPress={toggleTheme} end={value(isDark ? m.dark : m.light)} />
      </ListGroup>
      <ListGroup>
        <ListRow title={t.c.logout} icon="log-out" danger onPress={logout} end={null} />
      </ListGroup>
    </Screen>
  );
}
