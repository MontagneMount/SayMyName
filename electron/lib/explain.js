/**
 * AI 讲解（规划 2.2.4）
 * explain({ text, prev, next, title, onDelta, signal, refresh })
 *   → { text, cached, model, provider }
 * - 提示词带上前后各一句作为上下文，要求输出中文 Markdown：句子结构、重点词汇和短语、语法点、文化背景（有才写）、两个仿写例句。
 * - 结果缓存在 userdata/ai-cache/<hash>.json，hash = sha1(模型 | 提示词版本 | 句子)。命中缓存时整段一次性通过 onDelta 发出。
 * - 只在完整生成后写缓存；取消或出错不写。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeJsonAtomic } = require('./jsonfile');

const PROMPT_VERSION = 'explain-v1';

const SYSTEM = [
  '你是一位耐心的英语老师，学生是母语为中文的英语学习者（大约 CEFR B1）。',
  '请用中文讲解学生给出的英文句子，用 Markdown 输出，严格按下面的小标题顺序，不要输出别的开场白或总结：',
  '### 句子结构',
  '（主干是什么，从句 / 短语怎么挂上去；可以用「主语 + 谓语 + …」的形式拆解）',
  '### 重点词汇和短语',
  '（3–6 条，格式「- **词或短语** 词性 中文意思：在本句中的用法」）',
  '### 语法点',
  '（1–3 条，说明时态、语态、从句、非谓语等）',
  '### 文化背景',
  '（只有句子涉及文化、习俗、典故时才写这一节，否则整节省略）',
  '### 仿写例句',
  '（2 个，和原句结构相同、话题不同，格式「1. 英文 —— 中文」）',
  '要求：讲解简洁，总长度不超过 350 个汉字（例句不计）；英文单词保持原样；不要使用 HTML。',
].join('\n');

function buildMessages({ text, prev, next, title } = {}) {
  const ctx = [];
  if (title) ctx.push(`素材标题：${title}`);
  if (prev) ctx.push(`上一句：${prev}`);
  if (next) ctx.push(`下一句：${next}`);
  const user = (ctx.length ? ctx.join('\n') + '\n\n' : '') + `请讲解这句话：\n${text}`;
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: user },
  ];
}

function normText(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cacheKey(model, text) {
  return crypto
    .createHash('sha1')
    .update(`${model}|${PROMPT_VERSION}|${normText(text)}`)
    .digest('hex');
}

/**
 * @param {{ llm: object, cacheDir: string, route?: string }} opts
 */
function createExplainer({ llm, cacheDir, route = 'explain' }) {
  const fileOf = (key) => path.join(cacheDir, key + '.json');

  function modelFor() {
    const p = llm && llm.resolve(route);
    return p ? `${p.id}:${p.model}` : '';
  }

  function readCache(text) {
    const model = modelFor();
    if (!model) return null;
    try {
      const j = JSON.parse(fs.readFileSync(fileOf(cacheKey(model, text)), 'utf8'));
      return j && typeof j.markdown === 'string' && j.markdown ? j : null;
    } catch (_) {
      return null;
    }
  }

  async function explain({ text, prev, next, title, onDelta, signal, refresh = false } = {}) {
    const sentence = normText(text);
    if (!sentence) throw new Error('没有要讲解的句子');
    if (!refresh) {
      const hit = readCache(sentence);
      if (hit) {
        if (onDelta) onDelta(hit.markdown);
        return { text: hit.markdown, cached: true, model: hit.model, provider: hit.provider };
      }
    }
    const r = await llm.chat({
      route,
      messages: buildMessages({ text: sentence, prev: normText(prev), next: normText(next), title }),
      stream: true,
      onDelta,
      signal,
      temperature: 0.4,
      maxTokens: 900,
      timeoutMs: 90000,
    });
    const markdown = String(r.text || '').trim();
    if (markdown) {
      try {
        fs.mkdirSync(cacheDir, { recursive: true });
        writeJsonAtomic(fileOf(cacheKey(`${r.provider}:${r.model}`, sentence)), {
          v: PROMPT_VERSION,
          text: sentence,
          model: r.model,
          provider: r.provider,
          markdown,
          at: new Date().toISOString(),
        });
      } catch (_) {}
    }
    return { text: markdown, cached: false, model: r.model, provider: r.provider };
  }

  return { explain, readCache, cacheKey: (text) => cacheKey(modelFor(), text) };
}

module.exports = { createExplainer, buildMessages, cacheKey, PROMPT_VERSION, SYSTEM };
