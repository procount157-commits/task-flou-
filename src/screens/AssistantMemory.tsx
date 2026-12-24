// What the personal assistant knows, line by line: read it, correct it, delete it.
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { useLang, useTheme } from '@/ctx/Lang';
import { Memory, agentMemory, getAI } from '@/lib/integrations';
import { Badge, Btn, Card, Empty, IconBtn, Input, Loading, Row, Txt, confirm, notice } from '@/ui/kit';
import { Markdown } from '@/ui/Markdown';
import { VoiceToText } from '@/ui/shared';

const bodyOf = (raw: string) => raw.replace(/^---\n[\s\S]*?\n---\n?/, '');

export default function AssistantMemory() {
  const c = useTheme();
  const { t } = useLang();
  const m = t.coach.memory;
  const [data, setData] = useState<Memory | null>(null);
  const [off, setOff] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ file: string; body: string } | null>(null);
  const [fact, setFact] = useState('');

  const call = useCallback(async (change?: Parameters<typeof agentMemory>[2]) => {
    const ai = await getAI();
    setData(await agentMemory(ai.localUrl, ai.localToken, change));
  }, []);
  useEffect(() => { call().catch(() => setOff(true)); }, [call]);
  // a failed save keeps what was typed on the screen
  const change = async (x: Parameters<typeof agentMemory>[2]) => {
    try {
      await call(x);
      return true;
    } catch (e) {
      notice(String((e as Error).message), t.c.error);
      return false;
    }
  };
  const ask = (x: Parameters<typeof agentMemory>[2]) => confirm(t.coach.chat.delCard, () => change(x), t.c.delete, t.c.cancel);

  if (off) return <Empty icon="💻" text={m.off} />;
  if (!data) return <Loading />;

  const doc = (file: string, title: string, raw: string, meta?: React.ReactNode, removable?: boolean) => (
    <Card key={file}>
      <Row>
        <Pressable onPress={() => setOpen(open === file ? null : file)} accessibilityRole="button" style={{ flex: 1, gap: 4 }}>
          <Txt style={{ fontWeight: '700' }}>{title}</Txt>
          {meta}
        </Pressable>
        <IconBtn icon="✏️" label={t.c.edit} onPress={() => { setOpen(file); setEdit({ file, body: raw }); }} />
        {removable ? <IconBtn icon="🗑" label={t.c.delete} onPress={() => ask({ file })} /> : null}
      </Row>
      {edit?.file === file ? (
        <>
          <Input multiline value={edit.body} onChangeText={(body) => setEdit({ file, body })} style={{ minHeight: 300, backgroundColor: c.soft }} />
          <Row>
            <Btn small title={t.c.save} onPress={async () => (await change({ file, body: edit.body })) && setEdit(null)} />
            <Btn small kind="ghost" title={t.c.cancel} onPress={() => setEdit(null)} />
          </Row>
        </>
      ) : open === file ? <Markdown text={bodyOf(raw) || m.none} /> : null}
    </Card>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, maxWidth: 860, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
      <Txt v="muted">{m.hint}</Txt>
      {doc('me', `👤 ${m.me}`, data.me)}
      {doc('how-he-works', `🤝 ${m.how}`, data.how)}
      <Card>
        <Txt style={{ fontWeight: '700' }}>{`💡 ${m.facts} (${data.facts.length})`}</Txt>
        {[...data.facts].reverse().map((f) => (
          <Row key={f.id}>
            <View style={{ flex: 1 }}><Txt>{f.text}</Txt><Txt v="small">{[f.at, data.projects.find((p) => p.slug === f.project)?.title].filter(Boolean).join(' · ')}</Txt></View>
            <IconBtn icon="🗑" label={t.c.delete} onPress={() => ask({ fact: f.id })} />
          </Row>
        ))}
        <Row>
          <VoiceToText compact onText={(v) => v && setFact((p) => [p, v].filter(Boolean).join(' '))} />
          <View style={{ flex: 1 }}><Input placeholder={m.add} value={fact} onChangeText={setFact} style={{ backgroundColor: c.soft }} /></View>
          <Btn small title={t.c.save} disabled={!fact.trim()} onPress={async () => (await change({ add: fact.trim() })) && setFact('')} />
        </Row>
      </Card>
      <Txt v="sub">{`🗂 ${m.projects} (${data.projects.length})`}</Txt>
      {data.projects.map((p) => doc(`projects/${p.slug}`, p.title, p.body, (
        <>
          <Txt v="muted">{p.summary}</Txt>
          <Row gap={6} wrap>{[p.area, p.status].filter(Boolean).map((x) => <Badge key={x} text={x} />)}{p.updated ? <Txt v="small">{`${m.updated} ${p.updated}`}</Txt> : null}</Row>
        </>
      ), true))}
    </ScrollView>
  );
}
