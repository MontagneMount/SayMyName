/**
 * 自由复述（规划 2.1.6）：听完一段（3–8 句）后不看原文复述，给出
 * ① 本地指标：原文关键词（实词，词形还原）在复述里的覆盖率——不配模型也能用；
 * ② AI 评价（配了模型时）：要点覆盖、语言评价、更地道的说法、总分。只作参考。
 */
const { extractJson } = require('./llm');
const ecdict = require('./ecdict');
const { STOP } = require('./vocab');

// 停用词之外再去掉一些「虚」的常用词，关键词更像内容要点
const EXTRA_STOP = new Set(
  'last every near next really thing things way lot lots little big good new old start started day days time times year years people also'.split(
    ' ',
  ),
);

const PROMPT_VERSION = 'retell-v1';
const MAX_SOURCE = 2500;
const codeErr = (code, msg) => Object.assign(new Error(msg), { code });

const tokens = (t) =>
  String(t || '')
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .match(/[a-z][a-z'-]*/g) || [];

function lemmaOf(w) {
  const base = w.replace(/'s$/, '');
  try {
    return ecdict.lemma(base) || base;
  } catch (_) {
    return base;
  }
}

/** 原文关键词：去掉停用词和太短的词，词形还原后按出现次数取前 max 个（保持原文顺序） */
function keywords(text, { max = 15 } = {}) {
  const count = new Map();
  const first = new Map();
  const surface = new Map();
  tokens(text).forEach((w, i) => {
    if (w.length < 3 || STOP.has(w) || EXTRA_STOP.has(w)) return;
    const l = lemmaOf(w);
    if (STOP.has(l) || EXTRA_STOP.has(l)) return;
    count.set(l, (count.get(l) || 0) + 1);
    if (!first.has(l)) {
      first.set(l, i);
      surface.set(l, w);
    }
  });
  return [...count.keys()]
    .sort((a, b) => count.get(b) - count.get(a) || first.get(a) - first.get(b))
    .slice(0, max)
    .sort((a, b) => first.get(a) - first.get(b))
    .map((l) => ({ lemma: l, word: surface.get(l), count: count.get(l) }));
}

/** 关键词覆盖率 */
function coverage(kw, transcript) {
  const said = new Set(tokens(transcript).map(lemmaOf));
  const hits = kw.filter((k) => said.has(k.lemma) || said.has(k.word));
  const rate = kw.length ? Math.round((hits.length / kw.length) * 100) : 0;
  return {
    rate,
    hits: hits.map((k) => k.word),
    misses: kw.filter((k) => !hits.includes(k)).map((k) => k.word),
    words: tokens(transcript).length,
  };
}

function buildMessages(source, transcript) {
  return [
    {
      role: 'system',
      content:
        'You are an English speaking coach for Chinese learners. The learner listened to a short passage and then retold it from memory. ' +
        'The retelling is a speech-recognition transcript and may contain recognition errors; ignore obvious ASR mistakes. ' +
        'First extract 4-8 key points from the passage, then judge whether each point is covered. Reply with JSON only: ' +
        '{"points":[{"point":"key point in English","hit":true,"evidence":"quote from the retelling or empty"}],' +
        '"language":{"score":0-100,"comments_zh":"语言准确性和多样性的中文评语（1-2 句）"},' +
        '"better":[{"yours":"a phrase the learner said","better":"a more natural way","why_zh":"中文原因"}],' +
        '"total":0-100,"overall_zh":"一句中文总评"}. At most 3 items in "better".',
    },
    { role: 'user', content: `Passage:\n${source}\n\nRetelling:\n${transcript || '(nothing)'}` },
  ];
}

const clamp = (x) => {
  const n = Math.round(Number(x));
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
};

function validate(j) {
  if (!j || typeof j !== 'object') throw codeErr('BAD_JSON', '模型返回的不是有效的 JSON');
  const points = (Array.isArray(j.points) ? j.points : [])
    .filter((p) => p && p.point)
    .slice(0, 8)
    .map((p) => ({
      point: String(p.point),
      hit: p.hit === true || p.hit === 'true',
      evidence: String(p.evidence || ''),
    }));
  const lang = j.language && typeof j.language === 'object' ? j.language : {};
  const better = (Array.isArray(j.better) ? j.better : [])
    .filter((b) => b && b.better)
    .slice(0, 3)
    .map((b) => ({ yours: String(b.yours || ''), better: String(b.better), why: String(b.why_zh || b.why || '') }));
  const total = clamp(j.total);
  if (total === null && !points.length) throw codeErr('BAD_JSON', '模型没有给出评价');
  return {
    points,
    language: { score: clamp(lang.score), comments: String(lang.comments_zh || lang.comments || '') },
    better,
    total,
    overall: String(j.overall_zh || ''),
    version: PROMPT_VERSION,
  };
}

/** 没有 AI 时的总分：覆盖率为主，说得太少扣分 */
function localTotal(cov, sourceWords) {
  const lengthRatio = sourceWords ? Math.min(1, cov.words / (sourceWords * 0.4)) : 1;
  return Math.round(cov.rate * (0.6 + 0.4 * lengthRatio));
}

/**
 * @param {{llm?: object}} deps
 * @returns {{ evaluate: ({source, transcript, signal, useAi}) => Promise<object> }}
 */
function createRetell({ llm } = {}) {
  async function evaluate({ source, transcript, signal, useAi = true }) {
    const src = String(source || '').slice(0, MAX_SOURCE);
    if (!src.trim()) throw codeErr('EMPTY', '没有原文');
    const kw = keywords(src);
    const cov = coverage(kw, transcript);
    const local = { keywords: kw.map((k) => k.word), ...cov, total: localTotal(cov, tokens(src).length) };
    let ai = null;
    let aiError = '';
    if (useAi && llm && llm.ready && llm.ready('explain') && String(transcript || '').trim()) {
      try {
        const r = await llm.chat({
          route: 'explain',
          messages: buildMessages(src, transcript),
          json: true,
          signal,
          temperature: 0.2,
          maxTokens: 900,
        });
        ai = { ...validate(extractJson(r.text)), model: r.model };
      } catch (e) {
        if (signal && signal.aborted) throw e;
        aiError = (e && e.message) || String(e);
      }
    }
    return {
      transcript: String(transcript || ''),
      local,
      ai,
      aiError,
      total: ai && ai.total !== null ? ai.total : local.total,
    };
  }
  return { evaluate };
}

module.exports = { PROMPT_VERSION, keywords, coverage, buildMessages, validate, localTotal, createRetell };
