/**
 * 1.1.5 AI 生成素材
 * generate({ topic, level, words, genre }) → { title, text, paragraphs, keywords, check, model }
 * - 提示词约束 CEFR 等级（给出该等级的示例词和句长）、词数和体裁；要求只输出 JSON：{ title, paragraphs[], keywords[] }。
 * - 对话体每段一句「Name: 台词」，导入后自动标说话人（1.1.3），可以分角色配音和角色扮演。
 * - 返回前用 leveler 复核：等级偏差超过一级时 check.ok = false，界面提示是否重新生成。
 * - 解析容错：Markdown 代码块、JSON 被截断（补齐括号和引号）、paragraphs 是一整段字符串。
 */
const { extractJson } = require('./llm');
const { levelText, LEVELS } = require('./leveler');
const { wordCount } = require('./text');

const PROMPT_VERSION = 'generate-v1';
const GENRES = {
  narrative: { zh: '叙事', en: 'a short narrative story' },
  dialogue: { zh: '对话', en: 'a dialogue between two people' },
  speech: { zh: '演讲', en: 'a short speech or talk to an audience' },
};
/** 各等级的示例词和平均句长，写进提示词里约束难度 */
const LEVEL_HINT = {
  A1: { words: 'family, house, eat, like, big, happy, school, morning', len: '5–8' },
  A2: { words: 'weekend, holiday, invite, tired, prefer, ticket, cheap, borrow', len: '7–11' },
  B1: { words: 'improve, experience, decide, advice, environment, although, opinion', len: '10–15' },
  B2: { words: 'significant, approach, consequence, whereas, reliable, encourage, issue', len: '13–20' },
  C1: { words: 'nevertheless, substantial, inevitably, perceive, undermine, nuanced', len: '16–24' },
  C2: { words: 'notwithstanding, ubiquitous, paradigm, intrinsically, ostensibly', len: '18–28' },
};
const WORDS_MIN = 60;
const WORDS_MAX = 400;

function normalizeParams(p = {}) {
  const level = LEVELS.includes(p.level) ? p.level : 'B1';
  const genre = GENRES[p.genre] ? p.genre : 'narrative';
  const words = Math.min(WORDS_MAX, Math.max(WORDS_MIN, parseInt(p.words, 10) || 150));
  const topic = String(p.topic || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return { level, genre, words, topic: topic || 'daily life' };
}

function buildMessages(params) {
  const { level, genre, words, topic } = normalizeParams(params);
  const h = LEVEL_HINT[level];
  const sys = [
    'You write original English learning materials for Chinese learners who practise shadowing (listening and repeating sentence by sentence).',
    `Write ${GENRES[genre].en} about the topic given by the user.`,
    `Target CEFR level: ${level}. Use vocabulary typical of ${level} (for example: ${h.words}) and avoid words above this level. Average sentence length: ${h.len} words.`,
    `Length: about ${words} words in total (±15%).`,
    genre === 'dialogue'
      ? 'Use exactly two speakers with short first names. Each paragraph is ONE line in the form "Name: what they say". 8–20 lines.'
      : 'Use 2–5 paragraphs. Every sentence must end with . ! or ?',
    'Do not copy existing copyrighted texts. Natural, everyday English.',
    'Output ONLY one JSON object, no other text: {"title": "short English title", "paragraphs": ["..."], "keywords": ["5–8 useful words or phrases from the text"]}',
  ].join('\n');
  return [
    { role: 'system', content: sys },
    { role: 'user', content: `Topic: ${topic}` },
  ];
}

/** 被截断的 JSON：补上没闭合的字符串和括号再解析 */
function repairJson(text) {
  const s = String(text || '')
    .replace(/^[\s\S]*?(\{)/, '$1')
    .replace(/```\s*$/, '');
  const stack = [];
  let inStr = false;
  let esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']');
    else if (ch === '}' || ch === ']') stack.pop();
  }
  let fixed = s + (inStr ? '"' : '');
  fixed = fixed.replace(/,\s*$/, '');
  return JSON.parse(fixed + stack.reverse().join(''));
}

function parseReply(text) {
  try {
    return extractJson(text);
  } catch (e) {
    try {
      return repairJson(text);
    } catch (_) {
      throw e;
    }
  }
}

const str = (v, max = 2000) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** 清洗：paragraphs 可以是数组或一整段字符串；去掉空段和 Markdown 标记 */
function validate(raw, params = {}) {
  const j = raw && typeof raw === 'object' ? raw : {};
  const { genre } = normalizeParams(params);
  let paras = Array.isArray(j.paragraphs)
    ? j.paragraphs
    : typeof j.paragraphs === 'string'
      ? j.paragraphs.split(/\n+/)
      : typeof j.text === 'string'
        ? j.text.split(/\n+/)
        : [];
  paras = paras
    .map((p) =>
      str(p)
        .replace(/^[-*#>\s]+/, '')
        .replace(/\*\*/g, ''),
    )
    .filter((p) => /[A-Za-z]/.test(p))
    .slice(0, 40);
  if (!paras.length) throw new Error('AI 没有返回正文，请重新生成');
  const title = str(j.title, 80).replace(/^["']|["']$/g, '') || paras[0].split(/\s+/).slice(0, 6).join(' ');
  const keywords = (Array.isArray(j.keywords) ? j.keywords : [])
    .map((k) => str(k, 40))
    .filter(Boolean)
    .slice(0, 10);
  const text = paras.join(genre === 'dialogue' ? '\n' : '\n\n');
  return { title, paragraphs: paras, keywords, text, words: wordCount(paras.join(' ')) };
}

/** leveler 复核：偏差超过一级算不合格 */
function checkLevel(text, target) {
  const lv = levelText(text);
  const diff = LEVELS.indexOf(lv.level) - LEVELS.indexOf(target);
  return { level: lv.level, score: lv.score, diff, ok: Math.abs(diff) <= 1 };
}

function createGenerator({ llm, route = 'generate' }) {
  async function generate(params = {}, { signal } = {}) {
    const p = normalizeParams(params);
    const r = await llm.chat({
      route,
      messages: buildMessages(p),
      json: true,
      signal,
      temperature: 0.8,
      maxTokens: Math.round(p.words * 3 + 400),
      timeoutMs: 90000,
    });
    const out = validate(parseReply(r.text), p);
    return { ...out, params: p, check: checkLevel(out.text, p.level), model: r.model, v: PROMPT_VERSION };
  }
  return { generate };
}

module.exports = {
  createGenerator,
  buildMessages,
  normalizeParams,
  validate,
  parseReply,
  repairJson,
  checkLevel,
  GENRES,
  PROMPT_VERSION,
};
