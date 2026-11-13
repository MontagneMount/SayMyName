/**
 * 极简 Markdown 解析（规划 2.2.4 AI 讲解用）：只认标题、段落、有序 / 无序列表、引用、代码块，
 * 行内认 **粗体**、*斜体*、`代码`。输出纯数据（AST），由 Markdown.jsx 渲染成 React 元素，
 * 从不生成 HTML 字符串，所以模型输出里的 <script> 之类只会原样显示成文字。
 * 流式输出时每来一段就整体重新解析，未闭合的 ** 或 ` 按普通文字处理。
 */

/** 行内：返回 [{ t: 'text'|'b'|'i'|'code', v }] */
export function parseInline(s) {
  const out = [];
  const re = /(\*\*([^*]+?)\*\*|__([^_]+?)__|`([^`]+?)`|\*([^*\s][^*]*?)\*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ t: 'text', v: s.slice(last, m.index) });
    if (m[2] != null) out.push({ t: 'b', v: m[2] });
    else if (m[3] != null) out.push({ t: 'b', v: m[3] });
    else if (m[4] != null) out.push({ t: 'code', v: m[4] });
    else out.push({ t: 'i', v: m[5] });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ t: 'text', v: s.slice(last) });
  return out;
}

/** 块级：返回 [{ type: 'h', level, inline } | { type: 'p', inline } | { type: 'ul'|'ol', items: [inline], start } | { type: 'quote', inline } | { type: 'code', text } | { type: 'hr' }] */
export function parseMarkdown(src) {
  const lines = String(src || '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const blocks = [];
  let para = [];
  let list = null;
  const flushPara = () => {
    if (para.length) blocks.push({ type: 'p', inline: parseInline(para.join(' ')) });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (/^```/.test(line)) {
      flushPara();
      flushList();
      const buf = [];
      for (i++; i < lines.length && !/^```/.test(lines[i].trim()); i++) buf.push(lines[i]);
      blocks.push({ type: 'code', text: buf.join('\n') });
      continue;
    }
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      flushPara();
      flushList();
      blocks.push({ type: 'h', level: m[1].length, inline: parseInline(m[2].replace(/\s*#+\s*$/, '')) });
    } else if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flushPara();
      flushList();
      blocks.push({ type: 'hr' });
    } else if ((m = /^[-*+]\s+(.*)$/.exec(line))) {
      flushPara();
      if (!list || list.type !== 'ul') {
        flushList();
        list = { type: 'ul', items: [] };
      }
      list.items.push(parseInline(m[1]));
    } else if ((m = /^(\d+)[.)]\s+(.*)$/.exec(line))) {
      flushPara();
      if (!list || list.type !== 'ol') {
        flushList();
        list = { type: 'ol', start: Number(m[1]), items: [] };
      }
      list.items.push(parseInline(m[2]));
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      flushPara();
      flushList();
      blocks.push({ type: 'quote', inline: parseInline(m[1]) });
    } else if (list && /^\s{2,}/.test(raw)) {
      // 列表项的续行
      const items = list.items;
      items[items.length - 1] = items[items.length - 1].concat(parseInline(' ' + line));
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return blocks;
}
