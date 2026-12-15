import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { buildTree, childLevelFor, focusList, issues, type Health, type TreeNode } from '@/core/goaltree';
import { useLang, useTheme } from '@/ctx/Lang';
import { today } from '@/lib/dates';
import { useEntity } from '@/lib/db';
import type { Goal, GoalLevel } from '@/lib/types';
import { Badge, Btn, Card, Progress, Row, Section, Txt } from '@/ui/kit';
import { Tile } from '@/ui/list';

/** The whole pyramid on one page: what needs attention, what is wrong with the structure, and the tree. */
export function GoalTree({ onAdd, onEdit }: { onAdd: (level: GoalLevel | undefined, initial: Partial<Goal>) => void; onEdit: (g: Goal) => void }) {
  const c = useTheme();
  const { t } = useLang();
  const router = useRouter();
  const goals = useEntity('Goal');
  const tasks = useEntity('DailyTask').items;
  const habits = useEntity('Habit').items;
  const logs = useEntity('HabitLog').items;
  const day = today();
  const data = useMemo(() => ({ goals: goals.items, tasks, habits, logs, today: day }), [goals.items, tasks, habits, logs, day]);
  const tree = useMemo(() => buildTree(data), [data]);
  const focus = useMemo(() => focusList(data), [data]);
  const problems = useMemo(() => issues(data).filter((x) => x.kind !== 'overdue'), [data]);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);

  const COLOR: Record<Health, string> = { done: c.success, on_track: c.success, at_risk: c.warn, behind: c.danger, overdue: c.danger, no_deadline: c.muted };
  const askAI = (g: Goal) => router.push({ pathname: '/ai-coach', params: { ask: t.goals.planPrompt.replace('{g}', g.title) } } as any);
  const toggle = (id: string) => setClosed((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const row = (n: TreeNode, depth: number): React.ReactNode => {
    const g = n.goal;
    const open = !closed.has(g.id);
    const down = childLevelFor(g);
    return (
      <View key={g.id}>
        <Pressable onPress={() => router.push(`/goal?id=${g.id}` as any)} accessibilityRole="button"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, paddingStart: 6 + depth * 18, paddingEnd: 6, borderRadius: 10, backgroundColor: pressed ? c.soft : 'transparent' })}>
          {n.children.length ? (
            <Pressable onPress={() => toggle(g.id)} hitSlop={10} accessibilityLabel={open ? '−' : '+'}>
              <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={16} color={c.muted} style={{ transform: [{ scaleX: open ? 1 : -1 }] }} />
            </Pressable>
          ) : <View style={{ width: 16 }} />}
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: COLOR[n.health.status] }} accessibilityLabel={t.goals.health[n.health.status]} />
          <View style={{ flex: 1, gap: 4 }}>
            <Row gap={6}>
              <Txt style={{ flex: 1, fontWeight: depth ? '500' : '700', textDecorationLine: g.status === 'completed' ? 'line-through' : 'none' }} numberOfLines={2}>{g.title}</Txt>
              <Txt v="small" style={{ fontWeight: '600' }}>{n.progress}%</Txt>
            </Row>
            <Progress value={n.progress} height={5} color={g.color ?? COLOR[n.health.status]} />
            <Row wrap gap={4}>
              <Badge text={t.level[g.level]} />
              {g.due_date ? <Badge text={`📅 ${g.due_date}`} color={n.health.status === 'overdue' ? c.danger : undefined} /> : null}
              {n.health.status !== 'no_deadline' && n.health.status !== 'done' ? <Badge text={t.goals.health[n.health.status]} color={COLOR[n.health.status]} /> : null}
              {n.tasks ? <Badge text={`✅ ${n.tasksDone}/${n.tasks}`} /> : null}
              {n.habits ? <Badge text={`🔥 ${n.habits}`} /> : null}
              {(g.weight ?? 1) > 1 ? <Badge text={`⚖️ ${g.weight}`} /> : null}
            </Row>
          </View>
          {down ? (
            <Pressable onPress={() => onAdd(down, { parent_id: g.id, color: g.color })} hitSlop={8} accessibilityLabel={t.goals.addChild}>
              <Ionicons name="add-circle-outline" size={22} color={c.primary} />
            </Pressable>
          ) : null}
        </Pressable>
        {open ? n.children.map((k) => row(k, depth + 1)) : null}
      </View>
    );
  };

  const shownProblems = showAll ? problems : problems.slice(0, 4);
  return (
    <View style={{ gap: 12 }}>
      {focus.length ? (
        <Section title={`⚡ ${t.goals.focus}`}>
          {focus.map((f) => (
            <Card key={f.goal.id} onPress={() => router.push(`/goal?id=${f.goal.id}` as any)}>
              <Row>
                <Txt style={{ flex: 1, fontWeight: '600' }}>{f.goal.title}</Txt>
                <Badge text={t.goals.health[f.health]} color={COLOR[f.health]} />
              </Row>
              <Progress value={f.progress} color={COLOR[f.health]} />
              <Txt v="small">{f.progress}% · {t.goals.expected} {f.expected ?? 100}%{f.goal.due_date ? ` · 📅 ${f.goal.due_date}` : ''}</Txt>
              <Btn small kind="ghost" title={`✨ ${t.goals.planAI}`} onPress={() => askAI(f.goal)} />
            </Card>
          ))}
        </Section>
      ) : tree.length ? <Txt v="muted">{t.goals.allGood}</Txt> : null}

      {problems.length ? (
        <Section title={`🧭 ${t.goals.structure} (${problems.length})`}>
          <Card>
            {shownProblems.map((p, i) => (
              <View key={`${p.goal.id}-${p.kind}`} style={{ gap: 6, paddingVertical: 6, borderTopWidth: i ? 1 : 0, borderColor: c.border }}>
                <Txt style={{ fontWeight: '600' }} numberOfLines={1}>{p.goal.title} <Txt v="small">· {t.level[p.goal.level]}</Txt></Txt>
                <Txt v="small">{t.goals.issue[p.kind].replace('{p}', p.parent?.title ?? '').replace('{l}', p.suggest ? t.level[p.suggest] : '')}</Txt>
                <Row wrap gap={6}>
                  {p.kind === 'orphan' || p.kind === 'late_child' ? <Btn small kind="ghost" title={t.goals.link} onPress={() => onEdit(p.goal)} /> : null}
                  {p.kind === 'level_mismatch' && p.suggest ? <Btn small kind="ghost" title={t.goals.moveTo.replace('{l}', t.level[p.suggest])} onPress={() => goals.update(p.goal.id, { level: p.suggest! })} /> : null}
                  {p.kind === 'no_action' ? <Btn small kind="ghost" title={`✨ ${t.goals.planAI}`} onPress={() => askAI(p.goal)} /> : null}
                </Row>
              </View>
            ))}
            {problems.length > 4 ? <Btn small kind="ghost" title={showAll ? '▴' : `▾ +${problems.length - 4}`} onPress={() => setShowAll(!showAll)} /> : null}
          </Card>
        </Section>
      ) : null}

      <Section title={t.goals.tree}>
        {tree.length ? <Card>{tree.map((n) => row(n, 0))}</Card> : (
          <View style={{ alignItems: 'center', paddingVertical: 30, gap: 10 }}>
            <Tile icon="git-network" size={60} />
            <Txt v="muted" center style={{ lineHeight: 21 }}>{t.goals.treeEmpty}</Txt>
            <Row gap={8}>
              <Btn title={`+ ${t.goals.add}`} onPress={() => onAdd('one_year', {})} />
              <Btn kind="ghost" title={`✨ ${t.goals.planAI}`} onPress={() => router.push('/ai-coach' as any)} />
            </Row>
          </View>
        )}
      </Section>
    </View>
  );
}
