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

/* ---------- 3.2 网页版文件导入（TXT / SRT / VTT / LRC，Q82） ---------- */

/** "00:00:01,000" / "00:01,00" / "0:01.5" → 秒（和 electron/lib/import.js 的 parseTs 一致） */
function parseTs(str) {
  const parts = String(str).trim().replace(',', '.').split(':');
  let h = 0;
  let m = 0;
  let sec = 0;
  if (parts.length === 3) {
    h = parseFloat(parts[0]) || 0;
    m = parseFloat(parts[1]) || 0;
    sec = parseFloat(parts[2]) || 0;
  } else if (parts.length === 2) {
    m = parseFloat(parts[0]) || 0;
    sec = parseFloat(parts[1]) || 0;
  } else {
    sec = parseFloat(parts[0]) || 0;
  }
  return h * 3600 + m * 60 + sec;
}
const TS_RE = /(\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,3}|\d{1,3}:\d{2}(?::\d{2})?)/;

/** SRT / VTT（和桌面端 parseSubtitle 同一算法，单元测试比对） */
export function parseSubtitleWeb(raw) {
  let s = String(raw).replace(/\r/g, '');
  s = s.replace(/^WEBVTT.*$/m, '');
  s = s.replace(/^NOTE[\s\S]*?\n\n/gm, '');
  const cues = [];
  for (const b of s.split(/\n{2,}/)) {
    const lines = b.split('\n').filter((l) => l.trim() !== '');
    if (!lines.length) continue;
    const idx = lines.findIndex((l) => l.includes('-->'));
    if (idx < 0) continue;
    const [a, z] = lines[idx].split('-->');
    const startM = a && a.match(TS_RE);
    const endM = z && z.match(TS_RE);
    if (!startM || !endM) continue;
    const start = parseTs(startM[1]);
    const end = parseTs(endM[1]);
    if (!(end > start)) continue;
    const text = lines
      .slice(idx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\{[^}]*\}/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) cues.push({ start: round2(start), end: round2(end), text });
  }
  return cues;
}

/** LRC（和桌面端 parseLrc 同一算法） */
export function parseLrcWeb(raw) {
  const cues = [];
  const lines = String(raw).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,2}))?\]\s*(.+)$/);
    if (!m) continue;
    const start = +m[1] * 60 + +m[2] + (m[3] ? +m[3] / 100 : 0);
    const text = m[4].trim();
    if (!text) continue;
    const next = i + 1 < lines.length ? lines[i + 1].match(/^\[(\d{1,2}):(\d{2})/) : null;
    const end = next ? +next[1] * 60 + +next[2] : start + 3;
    cues.push({ start, end: Math.max(start + 1, end), text });
  }
  return cues;
}

const SENT_END = /[.?!。？！…"”」』)）]$/;

/** 字幕条 → 句子：相邻的字幕条拼到句末标点为止（最长 200 字），时间取首尾字幕条（网页版简化：不按词拆分时间） */
export function cuesToSegments(cues, lang = 'en') {
  const sep = lang === 'en' ? ' ' : '';
  const out = [];
  let cur = null;
  for (const c of cues) {
    if (!cur) cur = { text: c.text, start: c.start, end: c.end };
    else {
      cur.text += sep + c.text;
      cur.end = c.end;
    }
    if (SENT_END.test(cur.text) || cur.text.length >= 200) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out.map((s, idx) => ({
    id: `s${idx + 1}`,
    idx,
    text: s.text,
    start: round2(s.start),
    end: round2(s.end),
    timed: true,
    zh: '',
  }));
}

const TEXT_EXT = ['txt', 'md', 'text'];
const SUB_EXT = ['srt', 'vtt', 'lrc'];
export const WEB_FILE_ACCEPT = [...TEXT_EXT, ...SUB_EXT].map((x) => '.' + x).join(',');

/** 一个文件（名字 + 文字内容）→ 素材；不支持的格式报错，提示用桌面版 */
export function buildWebFileDoc(
  { name = '', text = '' } = {},
  { lang = 'en', wpm = 150, gap = 0.35, now = () => new Date() } = {},
) {
  const ext = (String(name).split('.').pop() || '').toLowerCase();
  const title = String(name).replace(/\.[^.]+$/, '') || '素材';
  if (TEXT_EXT.includes(ext)) {
    const doc = buildWebDoc(text, { title, lang, wpm, gap, now });
    const { pasted: _pasted, ...rest } = doc;
    return { ...rest, sourceType: 'text', sourceName: name };
  }
  if (SUB_EXT.includes(ext)) {
    const cues = ext === 'lrc' ? parseLrcWeb(text) : parseSubtitleWeb(text);
    if (!cues.length) throw new Error('字幕文件里没有解析到时间轴，请确认是标准 SRT/VTT/LRC');
    const segments = cuesToSegments(cues, lang);
    const d = now();
    return {
      id: 'w' + d.getTime().toString(36) + Math.random().toString(36).slice(2, 6),
      title,
      sourcePath: null,
      sourceName: name,
      sourceType: 'subtitle',
      createdAt: d.toISOString(),
      segments,
      playbackPath: null,
      duration: segments[segments.length - 1].end,
      hasTiming: true,
      textLength: segments.reduce((n, s) => n + s.text.length, 0),
      ...(lang && lang !== 'en' ? { lang } : {}),
    };
  }
  throw new Error('网页版只能导入 TXT / SRT / VTT / LRC；音视频、PDF、Word 请用桌面版');
}
