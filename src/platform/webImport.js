/**
 * 3.2 网页版「粘贴文本」导入（Q75 默认）：纯前端，不翻译、不配音。
 * 断句用浏览器自带的 Intl.Segmenter（按学习语言），时间轴按词数 / 字数和语速估算；
 * 结果的结构和桌面端 importText 一致（id / title / segments[{id, idx, text, start, end, timed, zh}] …）。
 */
const OPEN = '「『（(“';
const CLOSE = '」』）)”';
const TERM = '。！？!?…';
const round2 = (x) => Math.round(x * 100) / 100;

/** 日语等（和 electron/lib/lang.js 的 splitSentencesCjk 同一算法，单元测试比对两边结果一致） */
export function splitSentencesCjkWeb(input) {
  const text = String(input || '').replace(/\r\n?/g, '\n');
  const out = [];
  for (const line of text.split(/\n+/)) {
    let buf = '';
    let depth = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      buf += ch;
      if (OPEN.includes(ch)) depth++;
      else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
      else if (TERM.includes(ch) && depth === 0) {
        while (i + 1 < line.length && (TERM.includes(line[i + 1]) || CLOSE.includes(line[i + 1]))) buf += line[++i];
        out.push(buf);
        buf = '';
      }
    }
    out.push(buf);
  }
  return out.map((x) => x.replace(/[ \t\u3000]+/g, ' ').trim()).filter((x) => x && /[\p{L}\p{N}]/u.test(x));
}

export function splitSentencesWeb(text, lang = 'en') {
  if (lang !== 'en') return splitSentencesCjkWeb(text);
  const src = String(text || '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!src) return [];
  const out = [];
  // 英语：换行当硬断点，段内交给浏览器自带的 Intl.Segmenter（网页版预览用，桌面端仍是规则引擎）
  for (const para of src.split(/\n+/)) {
    const p = para.trim();
    if (!p) continue;
    const parts =
      typeof Intl !== 'undefined' && Intl.Segmenter
        ? [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(p)].map((x) => x.segment)
        : [p];
    for (const s of parts) if (s.trim()) out.push(s.trim());
  }
  return out;
}

function units(s, lang) {
  if (lang === 'en') return Math.max(1, s.split(/\s+/).filter(Boolean).length);
  return Math.max(1, Math.round(s.replace(/\s/g, '').length / 2)); // 日语：约 2 个字算一个「词」
}

export function buildWebDoc(rawText, { title = '', lang = 'en', wpm = 150, gap = 0.35, now = () => new Date() } = {}) {
  const text = String(rawText || '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (text.length < 3) throw new Error('粘贴的内容太短了');
  const sentences = splitSentencesWeb(text, lang);
  if (!sentences.length) throw new Error('这段文字里没有识别到句子');
  let t = 0;
  const segments = sentences.map((s, idx) => {
    const dur = (units(s, lang) / wpm) * 60;
    const seg = { id: `s${idx + 1}`, idx, text: s, start: round2(t), end: round2(t + dur), timed: false, zh: '' };
    t += dur + gap;
    return seg;
  });
  const head = text.replace(/\s+/g, ' ');
  const d = now();
  return {
    id: 'w' + d.getTime().toString(36) + Math.random().toString(36).slice(2, 6),
    title: String(title || '').trim() || head.slice(0, 40).trim() + (head.length > 40 ? '…' : ''),
    sourcePath: null,
    sourceType: 'text',
    createdAt: d.toISOString(),
    segments,
    playbackPath: null,
    duration: 0,
    hasTiming: false,
    textLength: text.length,
    pasted: true,
    ...(lang && lang !== 'en' ? { lang } : {}),
  };
}
