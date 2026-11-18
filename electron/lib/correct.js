/**
 * 语法与表达纠错（规划 2.2.3）
 * correct({ text, mode, refresh, signal }) → { original, corrected, edits, alternatives, overall, unchanged, cached, model }
 * - mode：'spoken'（口语转写，先去掉 um / uh 等填充词，要求保留口语风格）或 'written'（书面）。
 * - 模型输出 JSON：{ corrected, edits: [{ from, to, type, reason_zh }], alternatives: [{ text, note_zh }], overall_zh }。
 *   结果会校验和清洗：字段缺失时给安全默认值，edits 最多 12 条，alternatives 最多 3 条。
 * - 缓存在 ai-cache/correct-<hash>.json，hash = sha1(服务:模型 | 提示词版本 | 模式 | 文本)。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeJsonAtomic } = require('./jsonfile');
const { extractJson } = require('./llm');

const PROMPT_VERSION = 'correct-v1';
const MAX_CHARS = 2000;
const TYPES = ['grammar', 'word', 'spelling', 'punctuation', 'style', 'chinglish'];
const TYPE_ZH = {
  grammar: '语法',
  word: '用词',
  spelling: '拼写',
  punctuation: '标点',
  style: '表达',
  chinglish: '中式英语',
};

const FILLERS = /\b(?:um+|uh+|uhm+|erm+|er|hmm+|mm+|ah)\b(?:,|\.{2,}|…)?\s*/gi;

/** 口语转写预处理：去填充词、合并口吃式重复（I I think → I think）、整理空白 */
function stripFillers(text) {
  return String(text || '')
    .replace(FILLERS, '')
    .replace(/\b(\w+)(\s+\1\b)+/gi, '$1')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function normText(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function systemPrompt(mode) {
  return [
    '你是英语老师，帮母语为中文的学习者修改英文。只修改确实有错或明显不地道的地方，不要为了改而改。',
    mode === 'spoken'
      ? '这段文字是口语录音的转写：保留口语风格（缩写、口语词、短句都可以），不要改成书面语；不要纠正标点和大小写。'
      : '这段文字是书面表达：可以纠正标点、大小写和拼写。',
    '只输出一个 JSON 对象，不要输出其他内容，格式：',
    '{"corrected": "改好的全文", "edits": [{"from": "原文片段", "to": "改后片段", "type": "grammar|word|spelling|punctuation|style|chinglish", "reason_zh": "中文原因，一句话"}], "alternatives": [{"text": "更地道的整句或短语说法", "note_zh": "中文说明"}], "overall_zh": "一句话中文总评"}',
    '要求：edits 按原文顺序；没有错误时 corrected 和原文一样、edits 为空数组；alternatives 给 1–2 个。',
  ].join('\n');
}

function buildMessages(text, mode = 'written') {
  return [
    { role: 'system', content: systemPrompt(mode) },
    { role: 'user', content: text },
  ];
}

const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** 清洗模型返回的 JSON；不合法的条目直接丢掉 */
function validate(raw, original) {
  const j = raw && typeof raw === 'object' ? raw : {};
  const corrected = str(j.corrected, MAX_CHARS * 2) || original;
  const edits = (Array.isArray(j.edits) ? j.edits : [])
    .map((e) => ({
      from: str(e && e.from),
      to: str(e && e.to),
      type: TYPES.includes(e && e.type) ? e.type : 'grammar',
      reason: str(e && (e.reason_zh || e.reason)),
    }))
    .filter((e) => (e.from || e.to) && e.from !== e.to)
    .slice(0, 12);
  const alternatives = (Array.isArray(j.alternatives) ? j.alternatives : [])
    .map((a) =>
      typeof a === 'string'
        ? { text: str(a), note: '' }
        : { text: str(a && a.text), note: str(a && (a.note_zh || a.note)) },
    )
    .filter((a) => a.text)
    .slice(0, 3);
  const unchanged = normText(corrected) === normText(original);
  return {
    original,
    corrected,
    edits: unchanged ? [] : edits,
    alternatives,
    overall: str(j.overall_zh || j.overall),
    unchanged,
  };
}

function cacheKey(model, mode, text) {
  return crypto
    .createHash('sha1')
    .update(`${model}|${PROMPT_VERSION}|${mode}|${normText(text)}`)
    .digest('hex');
}

function createCorrector({ llm, cacheDir, route = 'explain' }) {
  const fileOf = (key) => path.join(cacheDir, `correct-${key}.json`);
  const modelOf = () => {
    const p = llm && llm.resolve(route);
    return p ? `${p.id}:${p.model}` : '';
  };

  async function correct({ text, mode = 'written', refresh = false, signal } = {}) {
    const m = mode === 'spoken' ? 'spoken' : 'written';
    const input = m === 'spoken' ? stripFillers(text) : normText(text);
    if (!input) throw new Error('没有要纠错的内容');
    if (input.length > MAX_CHARS) throw new Error(`一次最多 ${MAX_CHARS} 个字符，请分段提交`);
    const model = modelOf();
    if (!refresh && model) {
      try {
        const hit = JSON.parse(fs.readFileSync(fileOf(cacheKey(model, m, input)), 'utf8'));
        if (hit && hit.result) return { ...hit.result, cached: true, model: hit.model };
      } catch (_) {}
    }
    const r = await llm.chat({
      route,
      messages: buildMessages(input, m),
      json: true,
      signal,
      temperature: 0.2,
      maxTokens: 1500,
      timeoutMs: 90000,
    });
    const result = validate(extractJson(r.text), input);
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      writeJsonAtomic(fileOf(cacheKey(`${r.provider}:${r.model}`, m, input)), {
        v: PROMPT_VERSION,
        model: r.model,
        at: new Date().toISOString(),
        result,
      });
    } catch (_) {}
    return { ...result, cached: false, model: r.model };
  }

  return { correct };
}

module.exports = {
  createCorrector,
  stripFillers,
  validate,
  buildMessages,
  cacheKey,
  TYPES,
  TYPE_ZH,
  PROMPT_VERSION,
  MAX_CHARS,
};
