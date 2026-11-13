/**
 * 选择题干扰项（规划 2.3.2）。优先级：
 * ① 生词本里词性相同的其它词；② ECDICT 同词表、同词性、词频相近的词；③ 拼写相近的形近词（affect / effect）。
 */
const ecdict = require('./ecdict');

function editDistance(a, b) {
  a = String(a);
  b = String(b);
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

const posOf = (w) => {
  const e = ecdict.get(w) || ecdict.get(ecdict.lemma(w));
  return e && e.posList.length ? e.posList[0] : null;
};
const zhOf = (w, bankEntry) => (bankEntry && bankEntry.zh) || (ecdict.lookup(w) || {}).zh || '';

/**
 * @param {string} word 目标词
 * @param {Record<string, object>} bank 生词本 all()
 * @returns {{ forms: string[], distractors: { word: string, zh: string, from: string }[] }}
 */
function distractorsFor(word, bank = {}, { n = 3, shuffle = Math.random } = {}) {
  const w = String(word || '').toLowerCase();
  const forms = ecdict.forms(w);
  const ban = new Set(forms);
  const pos = posOf(w);
  const out = [];
  const add = (x, from) => {
    const k = String(x).toLowerCase();
    if (!k || ban.has(k) || out.some((o) => o.word === k)) return;
    const zh = zhOf(k, bank[k]);
    if (!zh) return;
    out.push({ word: k, zh, from });
  };
  // ① 生词本同词性（随机取，避免每次一样）
  const mine = Object.keys(bank).filter((k) => k !== w && !ban.has(k) && (!pos || posOf(k) === pos));
  for (let i = mine.length - 1; i > 0; i--) {
    const j = Math.floor(shuffle() * (i + 1));
    [mine[i], mine[j]] = [mine[j], mine[i]];
  }
  for (const k of mine.slice(0, n)) add(k, 'bank');
  // ② ECDICT 同词表同词性
  if (out.length < n)
    for (const k of ecdict.similarWords(w, { n: n * 2, exclude: out.map((o) => o.word) }))
      if (out.length < n) add(k, 'ecdict');
  // ③ 形近词（编辑距离 ≤ 2）兜底：从生词本找
  if (out.length < n) {
    for (const k of Object.keys(bank)) {
      if (out.length >= n) break;
      if (editDistance(k, w) <= 2) add(k, 'lookalike');
    }
  }
  return { forms, distractors: out.slice(0, n) };
}

module.exports = { distractorsFor, editDistance };
