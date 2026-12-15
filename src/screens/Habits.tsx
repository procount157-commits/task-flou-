import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import { HabitForm } from './forms';
import { useLang, useTheme } from '@/ctx/Lang';
import { lastDays, today } from '@/lib/dates';
import { db, useEntity } from '@/lib/db';
import { exportHabit } from '@/lib/gcal';
import { calcStreak, grantReward, habitScheduled, logDone, pct } from '@/lib/logic';
import type { Habit } from '@/lib/types';
import { DragArea, Draggable, DropZone } from '@/ui/drag';
import { Badge, Btn, Card, Check, Chips, Empty, Loading, Progress, Row, Screen, Sheet, Txt } from '@/ui/kit';
import { HABIT_SHELVES, HabitIdea, ideaIcon, ideaName } from '@/lib/habitLibrary';
import { AddMark, IconName, ListGroup, ListRow, MoreBtn, Tile } from '@/ui/list';
import { useCelebrate } from '@/ui/shared';
import { BarChart, ProgressStrip } from '@/ui/charts';
import { commitment, daySeries } from '@/lib/stats';

export default function Habits() {
  const c = useTheme();
  const { t, lang } = useLang();
  const habits = useEntity('Habit');
  const logs = useEntity('HabitLog');
  const rewards = useEntity('Reward');
  const celebrate = useCelebrate();
  const [form, setForm] = useState<Partial<Habit> | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const day = today();
  const week = lastDays(7);

  const ordered = useMemo(() => [...habits.items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), [habits.items]);
  // today's due habits and the last seven days, for the progress bar and the week chart
  const series7 = useMemo(() => daySeries([], habits.items, logs.items, [], 7, day), [habits.items, logs.items, day]);
  const todayRow = series7[series7.length - 1];

  // A missed day resets the streak, so stored streaks are re-derived from the logs whenever either changes.
  useEffect(() => {
    if (habits.loading || logs.loading) return;
    for (const h of habits.items) {
      const s = calcStreak(h, logs.items);
      if (s !== (h.streak ?? 0)) habits.update(h.id, { streak: s });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habits.items, logs.items, habits.loading, logs.loading]);

  const [shelf, setShelf] = useState(HABIT_SHELVES[0].key);
  const shown = HABIT_SHELVES.find((x) => x.key === shelf) ?? HABIT_SHELVES[0];
  const have = new Set(habits.items.map((h) => h.title.replace(/^\S+\s/, '')).concat(habits.items.map((h) => h.title)));
  const describe = (x: HabitIdea) =>
    [
      x.minutes ? t.habits.min.replace('{n}', String(x.minutes)) : null,
      x.daily_count && x.daily_count > 1 ? t.habits.times.replace('{n}', String(x.daily_count)) : t.habits.everyDay,
      x.time ? t.habits.at.replace('{t}', x.time) : null,
      x.target_days ? t.habits.challenge.replace('{n}', String(x.target_days)) : null,
    ].filter(Boolean).join(' · ');
  const adopt = (x: HabitIdea) => {
    const title = ideaName(x, lang);
    if (have.has(title)) return;
    habits.create({
      title, frequency: 'daily', repeat_days: [], daily_count: x.daily_count ?? 1, start_date: day, is_active: true, streak: 0, order: habits.items.length,
      icon: ideaIcon(x), time: x.time, minutes: x.minutes, target_days: x.target_days,
    });
  };
  const openShelf = (key: string) => {
    setShelf(key);
    setShowTemplates(true);
  };
  const [menu, setMenu] = useState<Habit | null>(null);

  const tap = async (h: Habit) => {
    const need = h.daily_count || 1;
    const log = logs.items.find((l) => l.habit_id === h.id && l.date === day);
    const count = (log?.count ?? (log?.completed ? need : 0)) >= need ? 0 : (log?.count ?? 0) + 1;
    const completed = count >= need;
    if (log) await logs.update(log.id, { count, completed });
    else await logs.create({ habit_id: h.id, date: day, count, completed });
    if (!completed) return;
    const streak = calcStreak(h, await db.list('HabitLog'));
    const reached = !!h.target_days && streak >= h.target_days;
    const got = reached && (await grantReward('habit', h));
    celebrate(got ? `${t.c.rewardUnlocked} ${h.reward_icon ?? '🎁'} ${h.reward_title}` : undefined);
  };

  const remove = async (id: string) => {
    await habits.remove(id);
    await db.removeWhere('HabitLog', (l) => l.habit_id === id);
  };

  const drop = async (h: Habit, zone: string) => {
    if (zone === 'delete') return remove(h.id);
    if (!zone.startsWith('item:')) return;
    const ids = ordered.map((x) => x.id).filter((id) => id !== h.id);
    ids.splice(ids.indexOf(zone.slice(5)), 0, h.id);
    await Promise.all(ids.map((id, order) => habits.update(id, { order })));
  };

  const clone = ({ id, created_date, updated_date, created_by_id, ...h }: Habit) =>
    habits.create({ ...h, title: `${h.title} ${t.c.copySuffix}`, streak: 0, order: habits.items.length, start_date: day });

  return (
    <DragArea>
      <Screen>
        <Row>
          <Btn title={`+ ${t.habits.add}`} onPress={() => setForm({})} style={{ flex: 1 }} />
          <Btn kind="ghost" title={t.habits.templates} onPress={() => openShelf(shelf)} style={{ flex: 1 }} />
        </Row>
        {todayRow && todayRow.habitsDue ? (
          <Card>
            <ProgressStrip icon="🔥" label={t.ana.habitsToday2} done={todayRow.habitsDone} total={todayRow.habitsDue} color={c.warn} />
            <Txt v="small">{t.ana.week}</Txt>
            <BarChart height={70} data={series7.map((w) => ({ label: t.daysShort[new Date(`${w.date}T12:00:00`).getDay()], value: w.habitsDone, value2: w.habitsDue, color: c.warn }))} />
          </Card>
        ) : null}
        {ordered.length < 4 ? (
          <ListGroup>
            <ListRow title={t.habits.miniTitle} sub={t.habits.miniSub} icon="flash" onPress={() => openShelf('mini')} />
          </ListGroup>
        ) : null}
        {habits.loading ? <Loading /> : !ordered.length ? <Empty icon="🔥" text={t.habits.empty} /> : ordered.map((h) => {
          const scheduled = habitScheduled(h, day);
          const need = h.daily_count || 1;
          const log = logs.items.find((l) => l.habit_id === h.id && l.date === day);
          const done = logDone(h, log);
          const streak = h.streak ?? 0;
          const reward = rewards.items.find((r) => r.linked_id === h.id && r.type === 'habit');
          return (
            <DropZone key={h.id} id={`item:${h.id}`}>
              <Draggable selfZone={`item:${h.id}`} onDrop={(z) => drop(h, z)}>
                <Card>
                  <Row>
                    <Check round on={done} disabled={!scheduled} onPress={() => tap(h)} />
                    {h.icon ? <Tile icon={h.icon as IconName} size={36} /> : null}
                    <View style={{ flex: 1, gap: 4 }}>
                      <Txt style={{ fontWeight: '600', fontSize: 15.5 }}>{h.title}</Txt>
                      <Row wrap gap={4}>
                        <Badge text={`🔥 ${streak} ${t.habits.streak}`} />
                        {need > 1 ? <Badge text={`${log?.count ?? 0}/${need}`} /> : null}
                        {h.minutes ? <Badge text={`⏱ ${t.habits.min.replace('{n}', String(h.minutes))}`} /> : null}
                        {h.time ? <Badge text={`⏰ ${h.time}`} /> : null}
                        {h.is_active === false ? <Badge text={t.habits.paused} color={c.muted} /> : !scheduled ? <Badge text={t.habits.notToday} color={c.muted} /> : null}
                      </Row>
                    </View>
                    <MoreBtn label={t.habits.options} onPress={() => setMenu(h)} />
                  </Row>
                  {scheduled && need > 1 ? (
                    <View style={{ gap: 3 }}>
                      <Row gap={6}>
                        <Txt v="small" style={{ flex: 1 }}>{t.habits.todayReps}</Txt>
                        <Txt v="small" style={{ fontWeight: '600' }}>{Math.min(log?.count ?? (done ? need : 0), need)}/{need}</Txt>
                      </Row>
                      <Progress value={pct(Math.min(log?.count ?? (done ? need : 0), need), need)} color={done ? c.success : h.color ?? c.primary} />
                    </View>
                  ) : null}
                  {(() => {
                    const rate = commitment(h, logs.items, 30);
                    return (
                      <View style={{ gap: 3 }}>
                        <Row gap={6}>
                          <Txt v="small" style={{ flex: 1 }}>{t.habits.consistency30}</Txt>
                          <Txt v="small" style={{ fontWeight: '600' }} color={rate >= 80 ? c.success : rate >= 50 ? c.warn : c.danger}>{rate}%</Txt>
                        </Row>
                        <Progress value={rate} height={6} color={rate >= 80 ? c.success : rate >= 50 ? c.warn : c.danger} />
                      </View>
                    );
                  })()}
                  {h.target_days ? (
                    <View style={{ gap: 3 }}>
                      <Progress value={pct(Math.min(streak, h.target_days), h.target_days)} color={h.color} />
                      <Txt v="small">{Math.min(streak, h.target_days)}/{h.target_days} {t.c.days}</Txt>
                    </View>
                  ) : null}
                  <Row gap={5}>
                    <Txt v="small">{t.habits.last7}</Txt>
                    {week.map((d) => {
                      const ok = logDone(h, logs.items.find((l) => l.habit_id === h.id && l.date === d));
                      return <View key={d} accessibilityLabel={`${d} ${ok ? t.c.completed : t.c.pending}`} style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: ok ? c.success : c.track }} />;
                    })}
                  </Row>
                  {h.reward_title ? (
                    <Row>
                      <Txt v="muted" style={{ flex: 1 }}>{h.reward_icon ?? '🎁'} {h.reward_title}{h.reward_description ? ` — ${h.reward_description}` : ''}</Txt>
                      {reward ? reward.is_claimed ? <Badge text={`✓ ${t.c.claimed}`} color={c.success} /> : <Btn small title={t.c.claim} onPress={() => rewards.update(reward.id, { is_claimed: true, claimed_date: day })} /> : null}
                    </Row>
                  ) : null}
                </Card>
              </Draggable>
            </DropZone>
          );
        })}
        <HabitForm visible={!!form} initial={form ?? undefined} onClose={() => setForm(null)} />
        <Sheet visible={showTemplates} onClose={() => setShowTemplates(false)} title={t.habits.templates}>
          <Chips scroll options={HABIT_SHELVES.map((x) => ({ value: x.key, label: lang === 'ar' ? x.ar : x.en }))} value={shelf} onChange={setShelf} />
          <Txt v="muted" style={{ lineHeight: 20 }}>{lang === 'ar' ? shown.hintAr : shown.hintEn}</Txt>
          <ListGroup>
            {shown.items.map((x) => {
              const added = have.has(ideaName(x, lang));
              return <ListRow key={x.en} title={ideaName(x, lang)} sub={describe(x)} icon={ideaIcon(x) as IconName} onPress={() => adopt(x)} end={<AddMark added={added} />} />;
            })}
          </ListGroup>
        </Sheet>
        <Sheet visible={!!menu} onClose={() => setMenu(null)} title={menu?.title}>
          {menu ? (
            <ListGroup>
              <ListRow title={t.c.edit} icon="create-outline" onPress={() => { setForm(menu); setMenu(null); }} />
              <ListRow title={t.habits.exportGcal} icon="calendar-outline" onPress={() => { exportHabit(menu, day); setMenu(null); }} />
              <ListRow title={t.c.copy} icon="copy-outline" onPress={() => { clone(menu); setMenu(null); }} />
              <ListRow title={t.c.delete} icon="trash-outline" danger end={null} onPress={() => { remove(menu.id); setMenu(null); }} />
            </ListGroup>
          ) : null}
        </Sheet>
      </Screen>
    </DragArea>
  );
}
