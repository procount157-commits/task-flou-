import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { useAuth } from '@/ctx/Auth';
import { useLang, useTheme, useThemeCtl } from '@/ctx/Lang';
import { usePomodoro } from '@/ctx/Pomodoro';
import { fmtClock } from '@/lib/dates';
import { db, useEntity } from '@/lib/db';
import type { Page } from '@/lib/types';
import { Text } from '@/ui/text';

type Item = { path: string; label: string; icon: keyof typeof Ionicons.glyphMap; match?: string[] };

// The desktop workspace's sidebar, in the manner of Notion and ClickUp: the workspace at the top,
// quick actions, the places of the app, the page tree, and settings at the bottom.
export function WebSidebar() {
  const c = useTheme();
  const { t, dir, lang, toggleLang } = useLang();
  const { isDark, toggleTheme } = useThemeCtl();
  const { user } = useAuth() as any;
  const router = useRouter();
  const path = usePathname();
  const pages = useEntity('Page').items;
  const [hover, setHover] = useState<string | null>(null);
  const [shut, setShut] = useState<Set<string>>(new Set());
  const [pagesOpen, setPagesOpen] = useState(true);
  const light = c.bg === '#ffffff';
  // ClickUp's sidebar: a faintly cool grey rail, a grey hover, and the open place tinted violet
  const side = light ? '#f9fafb' : '#18191b';
  const hoverBg = light ? '#eef0f3' : '#2a2b2f';
  const onBg = light ? '#efedfd' : 'rgba(139,123,242,0.18)';
  const align = dir === 'rtl' ? 'right' : 'left';

  const top: Item[] = [
    { path: '/search', label: t.search.title, icon: 'search-outline' },
    { path: '/plan', label: t.plan.title, icon: 'sparkles-outline' },
  ];
  const places: Item[] = [
    { path: '/', label: t.nav.tasks, icon: 'checkbox-outline', match: ['/', '/index'] },
    { path: '/calendar', label: t.nav.calendar, icon: 'calendar-outline' },
    { path: '/roadmap', label: t.nav.goals, icon: 'flag-outline', match: ['/roadmap', '/goal', '/goals'] },
    { path: '/habits', label: t.nav.habits, icon: 'flame-outline' },
    { path: '/journal', label: t.nav.journal, icon: 'book-outline' },
    { path: '/database', label: t.db.title, icon: 'grid-outline' },
    { path: '/pomodoro', label: t.nav.focus, icon: 'timer-outline' },
    { path: '/ai-coach', label: t.nav.aiCoach, icon: 'chatbubbles-outline' },
    { path: '/analytics', label: t.nav.analytics, icon: 'stats-chart-outline' },
  ];
  const bottom: Item[] = [
    { path: '/more', label: t.nav.more, icon: 'apps-outline' },
    { path: '/profile-settings', label: t.nav.settings, icon: 'settings-outline' },
  ];

  const isOn = (x: Item) => (x.match ?? [x.path]).some((m) => (m === '/' ? path === '/' : path === m || path.startsWith(m + '/')));

  const row = (key: string, label: string, icon: React.ReactNode, onPress: () => void, on = false, depth = 0, extra?: React.ReactNode) => (
    <Pressable key={key} onPress={onPress} onHoverIn={() => setHover(key)} onHoverOut={() => setHover((h) => (h === key ? null : h))} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 30, paddingStart: 10 + depth * 14, paddingEnd: 8, marginHorizontal: 6, borderRadius: 6, backgroundColor: on ? onBg : hover === key ? hoverBg : 'transparent' }}>
      {icon}
      <Text numberOfLines={1} style={{ flex: 1, color: on ? c.primary : c.text, fontSize: 13.5, fontWeight: on ? '600' : '500', textAlign: align }}>{label}</Text>
      {hover === key || on ? extra : null}
    </Pressable>
  );
  const item = (x: Item) => row(x.path, x.label, <Ionicons name={x.icon} size={17} color={isOn(x) ? c.primary : c.muted} />, () => router.navigate(x.path as any), isOn(x));

  const kids = useMemo(() => {
    const m = new Map<string, Page[]>();
    for (const p of pages) {
      const k = p.parent_id && pages.some((x) => x.id === p.parent_id) ? p.parent_id : '';
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    for (const v of m.values()) v.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return m;
  }, [pages]);
  const newPage = async (parent_id?: string) => {
    const p = await db.create('Page', { title: '', icon: '📄', parent_id, blocks: [], order: Date.now() } as any);
    router.navigate(`/pages?id=${p.id}` as any);
  };
  const pageRow = (p: Page, depth: number): React.ReactNode => {
    const sub = kids.get(p.id) ?? [];
    const open = !shut.has(p.id);
    const on = path === '/pages' && typeof window !== 'undefined' && window.location.search.includes(p.id);
    const chevron = (
      <Pressable onPress={() => setShut((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} hitSlop={4} style={{ width: 16, alignItems: 'center' }}>
        {hover === `p:${p.id}` && sub.length
          ? <Ionicons name={open ? 'chevron-down' : dir === 'rtl' ? 'chevron-back' : 'chevron-forward'} size={13} color={c.muted} />
          : <Text style={{ fontSize: 14 }}>{p.icon || '📄'}</Text>}
      </Pressable>
    );
    const add = (
      <Pressable onPress={() => newPage(p.id)} hitSlop={4} accessibilityLabel={t.pages.addSub}><Ionicons name="add" size={16} color={c.muted} /></Pressable>
    );
    return (
      <View key={p.id}>
        {row(`p:${p.id}`, p.title || t.pages.untitled, chevron, () => router.navigate(`/pages?id=${p.id}` as any), on, depth, add)}
        {open ? sub.map((s) => pageRow(s, depth + 1)) : null}
      </View>
    );
  };

  const name = user?.name || t.appName;
  return (
    <View style={{ width: 248, backgroundColor: side, borderEndWidth: 1, borderColor: c.border, direction: dir }}>
      <Pressable onPress={() => router.navigate('/profile-settings')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8 }}>
        <View style={{ width: 24, height: 24, borderRadius: 6, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', ...({ backgroundImage: 'linear-gradient(135deg, #7b68ee, #fd71af)' } as any) }}>
          <Text style={{ color: '#fff', fontSize: 12.5, fontWeight: '700' }}>{String(name).trim().charAt(0).toUpperCase()}</Text>
        </View>
        <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: 14, fontWeight: '600', textAlign: align }}>{t.appName} · {String(name).split(' ')[0]}</Text>
        <Ionicons name="chevron-expand" size={14} color={c.muted} />
      </Pressable>
      <ScrollView contentContainerStyle={{ paddingBottom: 12, gap: 1 }}>
        {top.map(item)}
        <View style={{ height: 12 }} />
        <Text style={{ color: c.muted, fontSize: 12, fontWeight: '600', paddingHorizontal: 16, paddingBottom: 4, textAlign: align }}>{t.web.workspace}</Text>
        {places.map(item)}
        <View style={{ height: 12 }} />
        <Pressable onPress={() => setPagesOpen((v) => !v)} onHoverIn={() => setHover('pages-head')} onHoverOut={() => setHover(null)}
          style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 4 }}>
          <Text style={{ flex: 1, color: c.muted, fontSize: 12, fontWeight: '600', textAlign: align }}>{t.pages.title}</Text>
          {hover === 'pages-head' ? <Pressable onPress={() => newPage()} hitSlop={6} accessibilityLabel={t.pages.newPage}><Ionicons name="add" size={16} color={c.muted} /></Pressable> : null}
        </Pressable>
        {pagesOpen ? (kids.get('') ?? []).map((p) => pageRow(p, 0)) : null}
        {pagesOpen ? row('new-page', t.pages.newPage, <Ionicons name="add" size={17} color={c.muted} />, () => newPage()) : null}
      </ScrollView>
      <View style={{ borderTopWidth: 1, borderColor: c.border, paddingVertical: 6, gap: 1 }}>
        {bottom.map(item)}
        <View style={{ flexDirection: 'row', gap: 4, paddingHorizontal: 12, paddingTop: 4 }}>
          <Pressable onPress={toggleTheme} accessibilityLabel={t.c.darkMode} style={{ padding: 6, borderRadius: 6 }}><Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={16} color={c.muted} /></Pressable>
          <Pressable onPress={toggleLang} style={{ padding: 6, borderRadius: 6 }}><Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '600' }}>{lang === 'ar' ? 'EN' : 'ع'}</Text></Pressable>
        </View>
      </View>
    </View>
  );
}

// The slim bar above every place on the desktop workspace, as ClickUp draws it: a breadcrumb on one side;
// on the other the running timer (or a button to start one) and the violet "+ Task" button.
export function DeskHeader({ title }: { title: string }) {
  const c = useTheme();
  const { t, dir } = useLang();
  const router = useRouter();
  const path = usePathname();
  const { session, remainingMs, pauseSession, resumeSession } = usePomodoro();
  const [hover, setHover] = useState<string | null>(null);
  const hov = (k: string) => ({ onHoverIn: () => setHover(k), onHoverOut: () => setHover((h) => (h === k ? null : h)) });
  const tint = !session || session.phase === 'focus' ? c.primary : c.success;
  return (
    <View style={{ height: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, backgroundColor: c.bg, borderBottomWidth: 1, borderColor: c.border, direction: dir }}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate('/'))} hitSlop={8} accessibilityLabel={t.c.back} {...hov('back')}
        style={{ padding: 5, borderRadius: 6, backgroundColor: hover === 'back' ? c.soft : 'transparent' }}>
        <Ionicons name={dir === 'rtl' ? 'arrow-forward' : 'arrow-back'} size={16} color={c.muted} />
      </Pressable>
      <Text style={{ color: c.muted, fontSize: 13.5 }}>{t.appName}</Text>
      <Ionicons name={dir === 'rtl' ? 'chevron-back' : 'chevron-forward'} size={12} color={c.muted} />
      <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: 13.5, fontWeight: '600', textAlign: dir === 'rtl' ? 'right' : 'left' }}>{title}</Text>

      {session ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 999, borderWidth: 1, borderColor: tint, overflow: 'hidden' }}>
          <Pressable onPress={session.paused ? resumeSession : pauseSession} accessibilityLabel={session.paused ? t.pomo.resume : t.pomo.pause}
            style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: tint }}>
            <Ionicons name={session.paused ? 'play' : 'pause'} size={13} color="#fff" />
          </Pressable>
          <Pressable onPress={() => router.navigate('/pomodoro')} {...hov('timer')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 28, backgroundColor: hover === 'timer' ? c.soft : 'transparent' }}>
            <Text style={{ color: tint, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'], direction: 'ltr' }}>{fmtClock(remainingMs)}</Text>
            <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12.5, maxWidth: 180 }}>{session.subTasks[session.step] ?? session.taskTitle}</Text>
          </Pressable>
        </View>
      ) : path !== '/pomodoro' ? (
        <Pressable onPress={() => router.navigate('/pomodoro')} {...hov('timer')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 6, borderWidth: 1, borderColor: c.border, backgroundColor: hover === 'timer' ? c.soft : 'transparent' }}>
          <Ionicons name="timer-outline" size={14} color={c.muted} />
          <Text style={{ color: c.text, fontSize: 12.5, fontWeight: '500' }}>{t.web.startTimer}</Text>
        </Pressable>
      ) : null}
      <Pressable onPress={() => router.navigate('/?add=1' as any)} {...hov('add')}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, height: 28, borderRadius: 6, backgroundColor: c.primary, opacity: hover === 'add' ? 0.9 : 1 }}>
        <Ionicons name="add" size={15} color="#fff" />
        <Text style={{ color: '#fff', fontSize: 12.5, fontWeight: '600' }}>{t.web.newTask}</Text>
      </Pressable>
    </View>
  );
}

// The page title under the bar, compact and full-width the way ClickUp opens a place.
export function DeskTitle({ title }: { title: string }) {
  const c = useTheme();
  const { dir } = useLang();
  return (
    <View style={{ width: '100%', maxWidth: 1280, alignSelf: 'center', paddingHorizontal: 44, paddingTop: 20, paddingBottom: 2, backgroundColor: c.bg, direction: dir }}>
      <Text numberOfLines={1} style={{ color: c.text, fontSize: 24, fontWeight: '700', textAlign: dir === 'rtl' ? 'right' : 'left' }}>{title}</Text>
    </View>
  );
}
