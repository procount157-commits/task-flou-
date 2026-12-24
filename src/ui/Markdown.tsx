// Draws an assistant's answer: headings, lists, links, tables and code, in the app's own type and colours.
import * as WebBrowser from 'expo-web-browser';
import React, { memo, useMemo } from 'react';
import { Platform, ScrollView, View } from 'react-native';

import { useTheme } from '@/ctx/Lang';
import { MdBlock, Span, parseMarkdown } from '@/core/markdown';
import { Text } from '@/ui/text';
import { Txt } from '@/ui/kit';

const open = (url: string) => (Platform.OS === 'web' ? window.open(url, '_blank', 'noopener,noreferrer') : WebBrowser.openBrowserAsync(url));

function Spans({ spans }: { spans: Span[] }) {
  const c = useTheme();
  return (
    <>
      {spans.map((s, i) => (
        <Text key={i} onPress={s.href ? () => open(s.href!) : undefined} accessibilityRole={s.href ? 'link' : undefined}
          style={{ ...(s.bold ? { fontWeight: '700' as const } : {}), ...(s.italic ? { fontStyle: 'italic' as const } : {}), ...(s.code ? { backgroundColor: c.soft } : {}), ...(s.href ? { color: c.primary, textDecorationLine: 'underline' as const } : {}) }}>
          {s.href && s.text === s.href ? s.href.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48) : s.text}
        </Text>
      ))}
    </>
  );
}

const BODY = { fontSize: 15, lineHeight: 26 };

function Block({ b }: { b: MdBlock }) {
  const c = useTheme();
  if (b.type === 'hr') return <View style={{ height: 1, backgroundColor: c.border, marginVertical: 6 }} />;
  if (b.type === 'code')
    return (
      <ScrollView horizontal style={{ backgroundColor: c.soft, borderRadius: 10, direction: 'ltr' }} contentContainerStyle={{ padding: 12 }}>
        <Text selectable style={{ color: c.text, fontSize: 13, lineHeight: 20, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined }}>{b.text}</Text>
      </ScrollView>
    );
  if (b.type === 'h') return <Txt style={{ fontSize: [20, 18, 16][b.level - 1], lineHeight: 30, fontWeight: '700', marginTop: 8 }}><Spans spans={b.spans} /></Txt>;
  if (b.type === 'li')
    return (
      <View style={{ flexDirection: 'row', gap: 8, paddingStart: 4 + b.depth * 18 }}>
        <Txt style={{ ...BODY, color: c.muted, minWidth: 14 }}>{b.mark}</Txt>
        <Txt style={{ ...BODY, flex: 1 }}><Spans spans={b.spans} /></Txt>
      </View>
    );
  if (b.type === 'quote') return <View style={{ borderStartWidth: 3, borderColor: c.border, paddingStart: 10 }}><Txt style={{ ...BODY, color: c.muted }}><Spans spans={b.spans} /></Txt></View>;
  if (b.type === 'table') {
    const width = Math.max(110, Math.min(230, 720 / (b.rows[0]?.length || 1)));
    return (
      <ScrollView horizontal contentContainerStyle={{ borderWidth: 1, borderColor: c.border, borderRadius: 10, overflow: 'hidden' }} style={{ flexGrow: 0 }}>
        <View>
          {b.rows.map((r, i) => (
            <View key={i} style={{ flexDirection: 'row', backgroundColor: i ? undefined : c.soft, borderTopWidth: i ? 1 : 0, borderColor: c.border }}>
              {r.map((x, k) => <View key={k} style={{ width, padding: 9 }}><Txt style={{ fontSize: 13.5, lineHeight: 21, fontWeight: i ? '400' : '700' }}><Spans spans={x} /></Txt></View>)}
            </View>
          ))}
        </View>
      </ScrollView>
    );
  }
  return <Txt style={BODY}><Spans spans={b.spans} /></Txt>;
}

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <View style={{ gap: 8 }}>{blocks.map((b, i) => <Block key={i} b={b} />)}</View>;
});
