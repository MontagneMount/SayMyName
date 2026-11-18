/**
 * 1.1.3 场景对话：识别「Name: 台词」格式，给每句标上说话人（seg.speaker）
 * 规则：至少 4 行、六成以上的行以「大写开头的名字 + 冒号」开头，说话人 2–6 个，才算对话；
 * 没有前缀的行算作上一个人接着说。
 */
const { splitSentences, estimateTimeline } = require('./text');

const SPEAKER_RE = /^\s*([A-Z][A-Za-z.'-]{0,15}(?: [A-Z][A-Za-z.'-]{0,15})?)\s*[:：]\s*(\S.*)$/;
const ZH_PREFIX_RE = /^\s*[^\s：:]{1,10}[：:]\s*/;
const NOT_NAMES = new Set(['Note', 'Tip', 'Answer', 'Question', 'Example', 'Http', 'Https']);

function parseLine(line) {
  const m = String(line || '').match(SPEAKER_RE);
  if (!m || NOT_NAMES.has(m[1])) return null;
  return { speaker: m[1], text: m[2].trim() };
}

/** 整段文字是对话就返回 [{ speaker, text }]，否则返回 null */
function parseDialogue(text) {
  const lines = String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 4) return null;
  const parsed = lines.map(parseLine);
  const hit = parsed.filter(Boolean);
  const speakers = [...new Set(hit.map((p) => p.speaker))];
  if (hit.length < 4 || hit.length < lines.length * 0.6 || speakers.length < 2 || speakers.length > 6) return null;
  const out = [];
  lines.forEach((l, i) => {
    const p = parsed[i];
    if (p) out.push({ ...p });
    else if (out.length) out[out.length - 1].text += ' ' + l;
  });
  return out;
}

/** 对话 → 句表：每行按句子再拆，拆出来的句子都归这一行的说话人 */
function dialogueSegments(lines, { wpm = 150, gap = 0.35 } = {}) {
  const flat = [];
  for (const l of lines) for (const s of splitSentences(l.text)) flat.push({ text: s, speaker: l.speaker });
  const tl = estimateTimeline(
    flat.map((f) => f.text),
    { wpm, gap },
  );
  return tl.map((s, i) => ({
    id: `s${i + 1}`,
    idx: i,
    text: s.text,
    start: s.start,
    end: s.end,
    timed: false,
    zh: '',
    speaker: flat[i].speaker,
  }));
}

/** 按出场顺序列出说话人 */
function speakersOf(segments) {
  return [...new Set((segments || []).map((s) => s && s.speaker).filter(Boolean))];
}

/** 素材包源文件用：英文「Waiter: …」拆出说话人；中文去掉「服务员：」前缀 */
function splitPackLine(en, zh = '') {
  const p = parseLine(en);
  if (!p) return { text: en, zh, speaker: '' };
  return { text: p.text, zh: String(zh).replace(ZH_PREFIX_RE, ''), speaker: p.speaker };
}

module.exports = { parseDialogue, dialogueSegments, speakersOf, splitPackLine, parseLine };
