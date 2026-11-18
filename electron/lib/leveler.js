/**
 * 自动定级（规划 1.1.1）：只做参考，最终等级由人工确认。
 * 依据：
 *  - 词汇：每个词按 ECDICT 的考试标签（中考/高考/四六级/考研/GRE）、牛津 3000、柯林斯星级和词频估一个 CEFR 等级，
 *    取“覆盖 92% 词次所需的等级”作为词汇等级；
 *  - 句法：平均句长（词）和 Flesch-Kincaid 年级。
 *  句长和难词占比合成一个分数，按阈值给出建议等级（粗略标定，只做参考）。
 */
const ecdict = require('./ecdict');

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
/** score 低于 CUTS[i] 就是 LEVELS[i] */
const CUTS = [1.1, 3, 4.4, 6.2, 8.5];
/** be / do / have 的变形词典里常常没有词频，直接当最基础的词 */
const IRREGULAR = Object.fromEntries(
  'am is are was were been being does did done has had having'.split(' ').map((w) => [w, 1]),
);
const SPEAKER = /^[A-Z][a-z]+(?: [A-Z][a-z]+)?:\s+/;
const MAX_REPEAT = 3;

/** 人名地名：在句中出现过大写、全文从没小写出现过的词（Lily、Sam） */
function findNames(sentences) {
  const upper = new Set();
  const lower = new Set();
  for (const s of sentences) {
    (s.match(/[A-Za-z]+/g) || []).forEach((t, i) => {
      if (/^[A-Z][a-z]+$/.test(t)) {
        if (i > 0) upper.add(t);
      } else lower.add(t.toLowerCase());
    });
  }
  return new Set([...upper].filter((t) => !lower.has(t.toLowerCase())));
}
const STOP_NAMES = /^[A-Z][a-z]+$/; // 句中大写词多半是人名地名，不计入

// 去掉重音符号：café → cafe、naïve → naive，避免被切成两个词
function plain(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// 缩写还原：don't→do、can't→can、won't→will、o'clock→clock、Tom's→Tom
const NOT_FORMS = { ca: 'can', wo: 'will', sha: 'shall', ai: 'be' };
function baseOf(token) {
  const m = /^([A-Za-z]+)n't$/i.exec(token);
  if (m) return NOT_FORMS[m[1].toLowerCase()] || m[1];
  if (/^o'clock$/i.test(token)) return 'clock';
  return token.replace(/'[a-z]+$/i, '');
}

// 英式拼写按美式词条也查一遍，取较低的等级：colourful → colorful、centre → center
function wordLevel(word) {
  const w = String(word || '').toLowerCase();
  const us = w
    .replace(/our/, 'or')
    .replace(/is(e|ed|es|ing)$/, 'iz$1')
    .replace(/tre$/, 'ter');
  const a = rawLevel(w);
  if (us === w) return a;
  const b = rawLevel(us);
  if (a == null) return b;
  return b == null ? a : Math.min(a, b);
}

function rawLevel(w) {
  if (IRREGULAR[w]) return 0;
  let base = ecdict.lemma(w) || w; // 变形词（joined）按原形算
  if (!Number.isFinite(ecdict.freqRank(base))) {
    // 词典没收录的变形：简单去掉词尾再试（scrolling → scroll）
    const stem = [
      w.replace(/ies$/, 'y'),
      w.replace(/(ing|ed|es|s)$/, ''),
      w.replace(/(.)\1(ing|ed)$/, '$1'),
      w.replace(/(ing|ed)$/, 'e'),
    ].find((x) => x !== w && Number.isFinite(ecdict.freqRank(x)));
    if (stem) base = stem;
  }
  const lv = entryLevel(base, w);
  // 词元可能是误判（number → numb），本词自己有词频时两者取低
  if (base !== w && Number.isFinite(ecdict.freqRank(w)) && ecdict.get(w)) {
    const own = entryLevel(w, w);
    if (own != null) return lv == null ? own : Math.min(lv, own);
  }
  return lv;
}

function entryLevel(base, w) {
  const e = ecdict.get(base) || ecdict.get(w);
  if (!e) return null;
  const frq = ecdict.freqRank(base);
  if (!Number.isFinite(frq)) return null; // 没有词频信息：多半是专有名词或拼写变体，不计入
  const tags = new Set(
    String(e.tag || '')
      .split(/\s+/)
      .filter(Boolean),
  );
  let byTag = null;
  if (tags.has('zk')) byTag = frq <= 800 ? 0 : 1;
  else if (tags.has('gk') || tags.has('cet4')) byTag = 2;
  else if (tags.has('cet6')) byTag = 3;
  else if (tags.has('ky') || tags.has('toefl') || tags.has('ielts')) byTag = 4;
  else if (tags.has('gre')) byTag = 5;
  let byFrq = frq <= 1000 ? 0 : frq <= 2500 ? 1 : frq <= 5000 ? 2 : frq <= 10000 ? 3 : frq <= 20000 ? 4 : 5;
  let lv = Math.min(byTag == null ? 5 : byTag, byFrq);
  const oxford = e.oxford === true || e.oxford === 1 || e.oxford === '1';
  if (oxford) lv = Math.min(lv, 2);
  else if ((Number(e.collins) || 0) <= 1 && lv < 3 && frq > 2500) lv = 3;
  return lv;
}

function syllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const m = w
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '')
    .replace(/^y/, '')
    .match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
}

/**
 * @param {string|string[]} input 全文或句子数组
 * @returns {{ level, levelIndex, vocabLevel, sentenceLevel, words, sentences, avgSentenceLength, fkGrade, coverage, hardWords }}
 */
function levelText(input) {
  const sentences = (Array.isArray(input) ? input : String(input || '').split(/(?<=[.!?])\s+/))
    .map((s) => plain(s).trim().replace(SPEAKER, '')) // 对话里的“Tom:”说话人标签不算
    .filter(Boolean);
  const names = findNames(sentences);
  const seen = new Map(); // 同一个词最多算 MAX_REPEAT 次，免得一个反复出现的词左右整篇的难度
  const counts = [0, 0, 0, 0, 0, 0];
  const hard = new Map();
  let words = 0;
  let syl = 0;
  let counted = 0;
  for (const s of sentences) {
    const toks = s.match(/(?<![0-9])[A-Za-z]+(?:'[a-z]+)?/g) || []; // 1990s 的 s 不算词
    toks.forEach((t, i) => {
      words++;
      syl += syllables(t);
      if (names.has(t) || (i > 0 && STOP_NAMES.test(t) && !ecdict.get(t.toLowerCase()))) return;
      const base = baseOf(t);
      const lv = wordLevel(base);
      if (lv == null) return;
      const k = ecdict.lemma(base.toLowerCase()) || base.toLowerCase(); // yawn / yawns / yawned 算同一个词
      seen.set(k, (seen.get(k) || 0) + 1);
      if (seen.get(k) > MAX_REPEAT) return;
      counts[lv]++;
      counted++;
      if (lv >= 3) hard.set(base.toLowerCase(), lv);
    });
  }
  const n = Math.max(1, sentences.length);
  const asl = words / n;
  const fk = 0.39 * asl + 11.8 * (syl / Math.max(1, words)) - 15.59;
  let acc = 0;
  let vocabLevel = 5;
  for (let i = 0; i < 6; i++) {
    acc += counts[i];
    if (acc / Math.max(1, counted) >= 0.92) {
      vocabLevel = i;
      break;
    }
  }
  const sentenceLevel = asl <= 8 ? 0 : asl <= 11 ? 1 : asl <= 15 ? 2 : asl <= 20 ? 3 : asl <= 25 ? 4 : 5;
  // 建议等级：句长（每 6 个词 1 分）+ B1 以上词次占比（每 3% 1 分），阈值用示范素材和一段学术文本粗略标定
  const hardPct = counted ? ((counts[2] + counts[3] + counts[4] + counts[5]) / counted) * 100 : 0;
  const score = asl / 6 + hardPct / 3;
  const idx = CUTS.findIndex((c) => score < c) === -1 ? 5 : CUTS.findIndex((c) => score < c);
  const coverage = {};
  LEVELS.forEach((l, i) => (coverage[l] = counted ? Math.round((counts[i] / counted) * 1000) / 10 : 0));
  return {
    level: LEVELS[idx],
    levelIndex: idx,
    score: Math.round(score * 100) / 100,
    hardPct: Math.round(hardPct * 10) / 10,
    vocabLevel: LEVELS[vocabLevel],
    sentenceLevel: LEVELS[sentenceLevel],
    words,
    sentences: sentences.length,
    avgSentenceLength: Math.round(asl * 10) / 10,
    fkGrade: Math.round(fk * 10) / 10,
    coverage,
    hardWords: [...hard.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([w]) => w),
  };
}

module.exports = {
  baseOf,
  levelText,
  wordLevel,
  LEVELS,
};
