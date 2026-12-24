// One e-mail the assistant wrote, before it leaves: who it goes to (read from the message itself, not from the
// assistant), the text in an editable field, and a send button of its own.
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useLang, useTheme } from '@/ctx/Lang';
import { getAI, mailSend, mailTarget } from '@/lib/integrations';
import { Btn, Input, Txt, notice } from '@/ui/kit';

type Mail = { reply_to?: number; to?: string; subject?: string; body: string };

export function EmailCard({ mail, sent, onSent }: { mail: Mail; sent: boolean; onSent: (body: string) => void }) {
  const c = useTheme();
  const { t } = useLang();
  const w = t.coach.chat.mail;
  const [body, setBody] = useState(mail.body);
  const [to, setTo] = useState<{ to: string; subject: string } | null>(mail.reply_to ? null : { to: mail.to ?? '', subject: mail.subject ?? '' });
  const [gone, setGone] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    if (!mail.reply_to || sent) return;
    getAI().then((ai) => mailTarget(ai.localUrl, ai.localToken, mail.reply_to!)).then(setTo, (e) => setGone(String(e.message) === 'ACCESS' ? w.access : w.gone));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mail.reply_to, sent]);

  const send = async () => {
    // two quick presses must not send twice
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const ai = await getAI();
      await mailSend(ai.localUrl, ai.localToken, { ...mail, body });
      onSent(body);
    } catch (e) {
      const m = String((e as Error).message);
      notice(m === 'PERMISSION' ? w.permission : m === 'UNKNOWN' ? w.unknown : m === 'ACCESS' ? w.access : m, t.c.error);
      lock.current = false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 6 }}>
      <Txt style={{ fontWeight: '600', fontSize: 13.5 }} color={sent ? c.success : c.text}>{`✉️ ${sent ? `${w.sent} ✓ ` : ''}${mail.reply_to ? w.reply : w.fresh} ${to?.to ?? ''}`}</Txt>
      {to?.subject ? <Txt v="muted">{to.subject}</Txt> : null}
      {gone ? <Txt v="small" color={c.danger}>{gone}</Txt> : null}
      {sent ? <Txt style={{ fontSize: 13.5, lineHeight: 23 }}>{body}</Txt> : (
        <>
          <Input multiline value={body} onChangeText={setBody} style={{ minHeight: 130, backgroundColor: c.soft }} />
          <Btn small title={w.send} onPress={send} loading={busy} disabled={!to?.to || !body.trim()} />
        </>
      )}
    </View>
  );
}
