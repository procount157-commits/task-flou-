import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';

import { useLang, useTheme } from '@/ctx/Lang';
import { kv, useKV } from '@/lib/db';
import { hourlyCard } from '@/lib/muse';
import { CHECKIN_DEFAULTS, CheckinSettings, initNotifications, scheduleCheckins } from '@/lib/notify';
import { Health, HealthPage, openHealth, phoneHealth, showHourlyCard } from '@/lib/phonelock';
import { Btn, Card, Progress, Row, Screen, Txt } from '@/ui/kit';
import { Tap } from '@/ui/motion';

const ICONS: Record<HealthPage, keyof typeof Ionicons.glyphMap> = {
  notify: 'notifications-outline', overlay: 'layers-outline', battery: 'battery-charging-outline', autostart: 'rocket-outline', fullScreen: 'lock-open-outline', exact: 'time-outline',
};

// Android says whether five of these are on; auto-start belongs to the maker's own app, so for that one
// the user's word is taken.
export function usePhone() {
  const [h, setH] = useState<Health | null>(phoneHealth);
  const [auto, setAuto] = useKV<boolean>('phone:autostart', false);
  const refresh = useCallback(() => setH(phoneHealth()), []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => st === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);
  const steps: { key: HealthPage; ok: boolean }[] = !h ? [] : [
    { key: 'notify', ok: h.notify },
    { key: 'overlay', ok: h.overlay },
    { key: 'battery', ok: h.battery },
    ...(h.autostart ? [{ key: 'autostart' as const, ok: auto }] : []),
    { key: 'fullScreen', ok: h.fullScreen },
    { key: 'exact', ok: h.exact },
  ];
  return { h, steps, left: steps.filter((s) => !s.ok).length, refresh, setAuto };
}

/** A line shown where reliability matters, only while something on this phone would break it. */
export function PhoneBanner() {
  const c = useTheme();
  const { t, dir } = useLang();
  const router = useRouter();
  const { left } = usePhone();
  if (!left) return null;
  return (
    <Tap onPress={() => router.push('/phone' as any)} feel="tap" accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.card, borderRadius: 14, borderWidth: 1.5, borderColor: c.warn, padding: 13 }}>
      <Ionicons name="warning-outline" size={22} color={c.warn} />
      <Txt style={{ flex: 1 }}>{t.phone.banner}</Txt>
      <Ionicons name={dir === 'rtl' ? 'chevron-back' : 'chevron-forward'} size={18} color={c.muted} />
    </Tap>
  );
}

const when = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** What stands between this phone and an hourly question that never goes missing, one step at a time. */
export default function Phone() {
  const c = useTheme();
  const { t, lang } = useLang();
  const { h, steps, left, refresh, setAuto } = usePhone();
  const rearm = async () => {
    await initNotifications();
    const s = { ...CHECKIN_DEFAULTS, ...(await kv.get<Partial<CheckinSettings>>('checkin', {})) };
    await scheduleCheckins(s, await hourlyCard(t, lang, s.every, s.tone));
    setTimeout(refresh, 700);
  };
  if (!h) return <Screen><Txt v="muted">{t.phone.ready}</Txt></Screen>;
  const next = steps.find((s) => !s.ok)?.key;
  const fact = (label: string, value: string, ok = true) => (
    <Row style={{ justifyContent: 'space-between' }}><Txt v="muted">{label}</Txt><Txt color={ok ? c.text : c.danger}>{value}</Txt></Row>
  );
  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <Txt v="h" color={left ? c.text : c.success}>{left ? t.phone.left.replace('{n}', String(left)) : t.phone.ready}</Txt>
        <Progress value={((steps.length - left) / steps.length) * 100} color={left ? c.warn : c.success} />
        {left ? <Txt v="muted">{t.phone.why.replace('{m}', h.maker)}</Txt> : null}
      </View>
      {steps.map(({ key, ok }) => (
        <Card key={key} style={{ borderColor: key === next ? c.primary : c.border }}>
          <Row gap={12} style={{ alignItems: 'flex-start' }}>
            <Ionicons name={ok ? 'checkmark-circle' : ICONS[key]} size={26} color={ok ? c.success : key === next ? c.primary : c.muted} />
            <View style={{ flex: 1, gap: 3 }}>
              <Txt style={{ fontWeight: '600' }}>{t.phone.steps[key].t}</Txt>
              {ok ? null : <Txt v="muted">{t.phone.steps[key].d}</Txt>}
            </View>
            {ok ? <Txt v="small" color={c.success}>{t.phone.done}</Txt> : null}
          </Row>
          {ok ? null : (
            <Row>
              <Btn style={{ flex: 1 }} kind={key === next ? 'primary' : 'ghost'} title={t.phone.open} onPress={() => openHealth(key)} />
              {key === 'autostart' ? <Btn style={{ flex: 1 }} kind="ghost" title={t.phone.didIt} onPress={() => setAuto(true)} /> : null}
            </Row>
          )}
        </Card>
      ))}
      <Txt v="muted">{t.phone.recents}</Txt>
      <Card>
        {fact(t.phone.clock, h.running ? t.phone.running : t.phone.stopped, h.running || !h.enabled)}
        {fact(t.phone.lastAsked, h.lastFired ? when(h.lastFired) : t.phone.never)}
        {fact(t.phone.nextAsk, h.nextAt ? when(h.nextAt) : '—')}
        {fact(h.maker, `${h.model} · Android ${h.sdk}`)}
        <Row>
          <Btn style={{ flex: 1 }} title={t.phone.test} onPress={async () => { await rearm(); showHourlyCard(); setTimeout(refresh, 900); }} />
          <Btn style={{ flex: 1 }} kind="ghost" title={t.phone.restart} onPress={rearm} />
        </Row>
      </Card>
    </Screen>
  );
}
