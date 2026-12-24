// The small part of Markdown an assistant's answer uses, as data: pure, tested, and safe on half a reply,
// because the text is parsed again and again while it is still arriving.
export type Span = { text: string; bold?: boolean; italic?: boolean; code?: boolean; href?: string };
export type MdBlock =
  | { type: 'h'; level: 1 | 2 | 3; spans: Span[] }
  | { type: 'p' | 'quote'; spans: Span[] }
  | { type: 'li'; spans: Span[]; depth: number; mark: string }
  | { type: 'code'; text: string }
  | { type: 'table'; rows: Span[][][] }
  | { type: 'hr' };

const INLINE = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^\s)]*)\)|(https?:\/\/[^\s<>)،؛]+[^\s<>)،؛.,:!?؟])|(?<![\w*])\*([^\s*][^*]*?)\*(?![\w*])/g;

export function spans(text: string): Span[] {
  const out: Span[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    if (m[1] != null) out.push({ text: m[1], code: true });
    else if (m[2] != null) out.push(...spans(m[2]).map((s) => ({ ...s, bold: true })));
    else if (m[3] != null) out.push({ text: m[3], ...(/^https?:\/\//.test(m[4]) ? { href: m[4] } : {}) });
    else if (m[5] != null) out.push({ text: m[5], href: m[5] });
    else out.push({ text: m[6], italic: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((x) => spans(x.trim().replace(/\\\|/g, '|')));

export function parseMarkdown(src: string): MdBlock[] {
  const out: MdBlock[] = [];
  const lines = src.replace(/\r/g, '').split('\n');
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ type: 'p', spans: spans(para.join('\n')) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const s = l.trim();
    if (/^```/.test(s)) {
      flush();
      const body: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i]);
      out.push({ type: 'code', text: body.join('\n') });
      continue;
    }
    if (!s) { flush(); continue; }
    if (s.startsWith('|') && /^\|?[\s:|-]*-[\s:|-]*$/.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('|')) {
      flush();
      const rows = [cells(s)];
      i++;
      while (i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) rows.push(cells(lines[++i]));
      out.push({ type: 'table', rows });
      continue;
    }
    const h = s.match(/^(#{1,6})\s+(.*)$/);
    const li = l.match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/);
    if (h) { flush(); out.push({ type: 'h', level: Math.min(3, h[1].length) as 1 | 2 | 3, spans: spans(h[2]) }); }
    else if (/^([-*_])\1{2,}$/.test(s)) { flush(); out.push({ type: 'hr' }); }
    else if (li) { flush(); out.push({ type: 'li', depth: Math.min(3, Math.floor(li[1].length / 2)), mark: /\d/.test(li[2]) ? li[2].replace(')', '.') : '•', spans: spans(li[3]) }); }
    else if (s.startsWith('>')) { flush(); out.push({ type: 'quote', spans: spans(s.replace(/^>\s?/, '')) }); }
    else para.push(s);
  }
  flush();
  return out;
}

/** What may be shown of a reply still arriving: the machine blocks at its end stay hidden. */
export const visiblePart = (text: string) => text.replace(/```(?:actions|memory|json)[\s\S]*?(```|$)/gi, '').replace(/`{1,3}[a-z]{0,7}$/i, '').trimEnd();

/** Reading aloud: words only. */
export const plainText = (text: string) =>
  parseMarkdown(text).map((b) => (b.type === 'hr' || b.type === 'code' ? '' : b.type === 'table' ? b.rows.map((r) => r.map((x) => x.map((s) => s.text).join('')).join('، ')).join('. ') : b.spans.filter((s) => !(s.href && s.text === s.href)).map((s) => s.text).join(''))).filter(Boolean).join('\n');
