// Notion-like page blocks: pure logic, no React, so it can be tested on its own.

export type BlockType = 'text' | 'h1' | 'h2' | 'h3' | 'bullet' | 'number' | 'todo' | 'toggle' | 'quote' | 'callout' | 'divider';

export interface Block {
  id: string;
  type: BlockType;
  text: string;
  checked?: boolean;
  // a toggle's open state and the lines folded inside it
  open?: boolean;
  children?: Block[];
}

export const BLOCK_TYPES: BlockType[] = ['text', 'h1', 'h2', 'h3', 'bullet', 'number', 'todo', 'toggle', 'quote', 'callout', 'divider'];

let seq = 0;
export const newId = () => `${Date.now().toString(36)}${(seq++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 5)}`;
export const block = (type: BlockType = 'text', text = ''): Block => ({ id: newId(), type, text, ...(type === 'toggle' ? { open: true, children: [] } : {}) });

// Markdown typed at the start of a line turns the block into that kind, as in Notion.
const SHORTCUTS: [RegExp, BlockType][] = [
  [/^###\s$/, 'h3'], [/^##\s$/, 'h2'], [/^#\s$/, 'h1'],
  [/^[-*]\s$/, 'bullet'], [/^1[.)]\s$/, 'number'], [/^\[\s?\]\s$/, 'todo'],
  [/^>\s$/, 'toggle'], [/^"\s$/, 'quote'], [/^!\s$/, 'callout'], [/^---$/, 'divider'],
];
export function shortcut(text: string): BlockType | null {
  for (const [re, type] of SHORTCUTS) if (re.test(text)) return type;
  return null;
}

// Lists continue on the next line; everything else starts a plain paragraph.
export const nextType = (type: BlockType): BlockType => (type === 'bullet' || type === 'number' || type === 'todo' ? type : 'text');

// "/" at the start of a line opens the menu; the words after it filter the menu by name in either language.
export function slashQuery(text: string): string | null {
  const m = text.match(/^\/(.*)$/);
  return m ? m[1].trim().toLowerCase() : null;
}
export function filterTypes(query: string, names: Record<BlockType, string>): BlockType[] {
  if (!query) return BLOCK_TYPES;
  return BLOCK_TYPES.filter((k) => k.includes(query) || names[k].toLowerCase().includes(query));
}

// A newline typed into a block splits it: the text before stays, the text after becomes a new block below.
export function splitAt(blocks: Block[], id: string, text: string): { blocks: Block[]; focus: string } | null {
  const i = blocks.findIndex((b) => b.id === id);
  if (i < 0 || !text.includes('\n')) return null;
  const cur = blocks[i];
  const [head, ...rest] = text.split('\n');
  // Enter on an empty list item ends the list, the way every editor does
  if (!head && !rest.join('') && cur.type !== 'text' && nextType(cur.type) === cur.type) {
    const out = blocks.slice();
    out[i] = { ...cur, type: 'text', text: '' };
    return { blocks: out, focus: cur.id };
  }
  const added = rest.map((line) => block(nextType(cur.type), line));
  const out = [...blocks.slice(0, i), { ...cur, text: head }, ...added, ...blocks.slice(i + 1)];
  return { blocks: out, focus: added[added.length - 1].id };
}

// Backspace on an empty block: a styled block first becomes plain text, a plain one is removed.
export function backspace(blocks: Block[], id: string): { blocks: Block[]; focus: string | null } {
  const i = blocks.findIndex((b) => b.id === id);
  if (i < 0) return { blocks, focus: null };
  const cur = blocks[i];
  if (cur.type !== 'text' && cur.type !== 'divider') {
    const out = blocks.slice();
    out[i] = { ...cur, type: 'text' };
    return { blocks: out, focus: id };
  }
  if (blocks.length === 1) return { blocks, focus: id };
  return { blocks: blocks.filter((b) => b.id !== id), focus: blocks[Math.max(0, i - 1)].id };
}

export function move(blocks: Block[], id: string, by: -1 | 1): Block[] {
  const i = blocks.findIndex((b) => b.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= blocks.length) return blocks;
  const out = blocks.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

// The running number of a numbered item: counts the numbered items directly above it.
export function numberOf(blocks: Block[], i: number): number {
  let n = 1;
  for (let k = i - 1; k >= 0 && blocks[k].type === 'number'; k--) n++;
  return n;
}

// Plain text of a page, for search, previews and sending to the AI.
export function toPlain(blocks: Block[]): string {
  return blocks.map((b, i) => {
    const kids = b.children?.length ? '\n' + b.children.map((c) => `  ${c.text}`).join('\n') : '';
    switch (b.type) {
      case 'h1': return `# ${b.text}`;
      case 'h2': return `## ${b.text}`;
      case 'h3': return `### ${b.text}`;
      case 'bullet': return `- ${b.text}`;
      case 'number': return `${numberOf(blocks, i)}. ${b.text}`;
      case 'todo': return `[${b.checked ? 'x' : ' '}] ${b.text}`;
      case 'toggle': return `> ${b.text}${kids}`;
      case 'quote': return `" ${b.text}`;
      case 'divider': return '---';
      default: return b.text;
    }
  }).join('\n');
}

// The reverse: markdown-ish lines (from the AI or pasted text) back into blocks.
export function fromPlain(text: string): Block[] {
  const out: Block[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const indented = /^\s{2,}\S/.test(raw) && out.length && out[out.length - 1].type === 'toggle';
    if (indented) {
      out[out.length - 1].children!.push(block('text', line.trim().replace(/^[-*]\s+/, '')));
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^###\s+(.*)/))) out.push(block('h3', m[1]));
    else if ((m = line.match(/^##\s+(.*)/))) out.push(block('h2', m[1]));
    else if ((m = line.match(/^#\s+(.*)/))) out.push(block('h1', m[1]));
    else if ((m = line.match(/^\s*\[( |x|X)?\]\s+(.*)/))) out.push({ ...block('todo', m[2]), checked: /x/i.test(m[1] ?? '') });
    else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) out.push(block('bullet', m[1]));
    else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) out.push(block('number', m[1]));
    else if ((m = line.match(/^>\s+(.*)/))) out.push(block('toggle', m[1]));
    else if (/^-{3,}$/.test(line)) out.push(block('divider'));
    else out.push(block('text', line.replace(/\*\*/g, '')));
  }
  return out.length ? out : [block()];
}
