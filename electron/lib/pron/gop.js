/**
 * 音素级打分（规划 2.1.1）：CTC 强制对齐 + GOP（Goodness of Pronunciation）。
 *
 * 输入是音素识别模型（wav2vec2-lv-60-espeak-cv-ft，输出 espeak 风格 IPA 记号）逐帧的 logits，
 * 和句子里每个词的 CMUdict 音素。流程：
 *   1. buildUnits：每个 ARPAbet 音素 → 模型词表里「算作同一个音」的记号集合（例如 T 也接受闪音 ɾ）；
 *      元音 + R 合并成一个单元（模型常输出 ɑːɹ 这样的合并记号）；查不到的词变成可跳过的「通配」单元。
 *   2. align：带空白的 CTC Viterbi 强制对齐，非重读的 ə/ɪ 可以被跳过（连读吞音不扣分）。
 *   3. score：每个单元的置信度 = 段内「非空白概率」加权的目标记号概率；低于阈值判为可能读错，
 *      并给出段内最像的其他记号（「/θ/ 听起来像 /s/」）。
 * 阈值是凭经验定的初值，需要用真人录音校准（见待确认问题）。
 */

// ARPAbet（去掉重音数字）→ 模型里可接受的记号
const TARGETS = {
  AA: ['ɑː', 'ɑ', 'ɒ', 'a', 'aː'],
  AE: ['æ', 'a'],
  AH: ['ʌ', 'ə', 'ɐ'],
  AH0: ['ə', 'ɐ', 'ᵻ', 'ʌ', 'ɪ'],
  AO: ['ɔː', 'ɔ', 'ɑː', 'ɑ', 'ɒ'],
  AW: ['aʊ'],
  AY: ['aɪ'],
  EH: ['ɛ', 'e'],
  ER: ['ɜː', 'ɝ', 'ɚ', 'ɜ'],
  ER0: ['ɚ', 'ə', 'ɜː'],
  EY: ['eɪ', 'e', 'eː'],
  IH: ['ɪ', 'ᵻ', 'i'],
  IH0: ['ɪ', 'ᵻ', 'i', 'ə'],
  IY: ['iː', 'i'],
  OW: ['oʊ', 'o', 'oː', 'əʊ'],
  OY: ['ɔɪ'],
  UH: ['ʊ'],
  UW: ['uː', 'u'],
  B: ['b'],
  CH: ['tʃ'],
  D: ['d', 'ɾ'],
  DH: ['ð'],
  F: ['f'],
  G: ['ɡ'],
  HH: ['h'],
  JH: ['dʒ'],
  K: ['k'],
  L: ['l', 'ɫ', 'əl'],
  M: ['m'],
  N: ['n', 'n̩'],
  NG: ['ŋ'],
  P: ['p'],
  R: ['ɹ', 'r'],
  S: ['s'],
  SH: ['ʃ'],
  T: ['t', 'ɾ', 'ʔ'],
  TH: ['θ'],
  V: ['v'],
  W: ['w'],
  Y: ['j'],
  Z: ['z'],
  ZH: ['ʒ'],
};
// 元音 + R 的合并记号
const R_COMBOS = {
  AA: ['ɑːɹ'],
  AO: ['ɔːɹ', 'oːɹ'],
  OW: ['oːɹ', 'ɔːɹ'],
  IH: ['ɪɹ', 'iə'],
  IY: ['ɪɹ', 'iə'],
  EH: ['ɛɹ'],
  EY: ['ɛɹ'],
  AE: ['ɛɹ'],
  UH: ['ʊɹ'],
  UW: ['ʊɹ'],
  AY: ['aɪɚ', 'aɪə'],
};

const base = (p) => p.replace(/\d/, '');
const targetsOf = (p) => TARGETS[p] || TARGETS[base(p)] || [];
const isVowel = (p) => /\d/.test(p);
/** 非重读的 ə / ɪ / ɚ 可以被吞掉 */
const optionalPhone = (p) => p === 'AH0' || p === 'IH0' || p === 'ER0';

/**
 * @param {{word:string, phones:string[]|null}[]} words
 * @param {Record<string, number>} vocab 记号 → id
 * @returns {{ids:number[], members:{w:number,i:number,phone:string}[], optional:boolean, wildcard:boolean, label:string}[]}
 */
function buildUnits(words, vocab, { blank = 0 } = {}) {
  const idsOf = (tokens) => [...new Set(tokens.map((t) => vocab[t]).filter((x) => x !== undefined && x !== blank))];
  const special = new Set(['<pad>', '<s>', '</s>', '<unk>'].map((t) => vocab[t]).filter((x) => x !== undefined));
  const all = Object.values(vocab).filter((id) => id !== blank && !special.has(id));
  const units = [];
  words.forEach((w, wi) => {
    const ph = w.phones;
    if (!ph || !ph.length) {
      units.push({ ids: all, members: [], optional: true, wildcard: true, label: '*' });
      return;
    }
    for (let i = 0; i < ph.length; i++) {
      const p = ph[i];
      const next = ph[i + 1];
      if (isVowel(p) && next === 'R' && R_COMBOS[base(p)]) {
        const tokens = [...targetsOf(p), ...R_COMBOS[base(p)], ...TARGETS.R];
        units.push({
          ids: idsOf(tokens),
          members: [
            { w: wi, i, phone: p },
            { w: wi, i: i + 1, phone: 'R' },
          ],
          optional: false,
          wildcard: false,
          label: `${base(p)}+R`,
        });
        i++;
        continue;
      }
      const ids = idsOf(targetsOf(p));
      units.push({
        ids,
        members: [{ w: wi, i, phone: p }],
        optional: optionalPhone(p) || !ids.length,
        wildcard: false,
        label: p,
      });
    }
  });
  return units;
}

/** 每帧 log-softmax（原地返回新数组） */
function logSoftmax(logits, T, V) {
  const out = new Float32Array(T * V);
  for (let t = 0; t < T; t++) {
    let max = -Infinity;
    for (let v = 0; v < V; v++) max = Math.max(max, logits[t * V + v]);
    let sum = 0;
    for (let v = 0; v < V; v++) sum += Math.exp(logits[t * V + v] - max);
    const lse = max + Math.log(sum);
    for (let v = 0; v < V; v++) out[t * V + v] = logits[t * V + v] - lse;
  }
  return out;
}

const logAddExp = (a, b) =>
  a === -Infinity ? b : b === -Infinity ? a : Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b)));

/** 一帧上某个记号集合的 log 概率 */
function setLogProb(lp, t, V, ids) {
  let acc = -Infinity;
  for (const id of ids) acc = logAddExp(acc, lp[t * V + id]);
  return acc;
}

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * CTC Viterbi 强制对齐。状态 2u+1 是第 u 个单元，偶数状态是空白。
 * 可选单元允许整个跳过（不占帧）。
 * @returns {Array<{start:number,end:number}|null>} 每个单元占的帧区间（含 end），被跳过的为 null；对不上返回 null
 */
function align(lp, T, V, units, { blank = 0, wildcardPenalty = 2 } = {}) {
  const U = units.length;
  if (!U) return [];
  const S = 2 * U + 1;
  const NEG = -Infinity;
  const emit = new Float32Array(T * U);
  for (let t = 0; t < T; t++)
    for (let u = 0; u < U; u++)
      emit[t * U + u] = units[u].ids.length
        ? setLogProb(lp, t, V, units[u].ids) - (units[u].wildcard ? wildcardPenalty : 0)
        : NEG;
  const blankLp = (t) => lp[t * V + blank];
  const em = (t, s) => (s % 2 === 0 ? blankLp(t) : emit[t * U + (s - 1) / 2]);

  // 允许的前驱
  const preds = [];
  for (let s = 0; s < S; s++) {
    const list = [s];
    if (s >= 1) list.push(s - 1);
    if (s % 2 === 1 && s >= 3) {
      const u = (s - 1) / 2;
      if (!sameSet(units[u].ids, units[u - 1].ids)) list.push(s - 2);
      // 跳过前一个可选单元：从再前一个单元或它前面的空白直接过来
      if (units[u - 1].optional) {
        list.push(s - 3);
        if (s >= 5 && !sameSet(units[u].ids, units[u - 2].ids)) list.push(s - 4);
      }
    }
    if (s % 2 === 0 && s >= 2 && units[s / 2 - 1].optional) list.push(s - 2); // 空白 → 跳过可选单元 → 空白
    preds.push(list);
  }
  // 起点也可以跳过开头的可选单元
  const starts = new Set([0, 1]);
  for (let u = 0; u < U && units[u].optional; u++) {
    starts.add(2 * u + 2);
    starts.add(2 * u + 3);
  }

  let prev = new Float64Array(S).fill(NEG);
  const back = new Int16Array(T * S).fill(-1);
  for (const s of starts) if (s < S) prev[s] = em(0, s);
  for (let t = 1; t < T; t++) {
    const cur = new Float64Array(S).fill(NEG);
    for (let s = 0; s < S; s++) {
      let best = NEG;
      let arg = -1;
      for (const q of preds[s]) {
        if (prev[q] > best) {
          best = prev[q];
          arg = q;
        }
      }
      if (arg < 0 || best === NEG) continue;
      cur[s] = best + em(t, s);
      back[t * S + s] = arg;
    }
    prev = cur;
  }
  // 终点：最后的空白或最后一个单元；也可以是跳过了结尾可选单元之后的状态
  const ends = [S - 1, S - 2];
  for (let u = U - 1; u >= 0 && units[u].optional; u--) ends.push(2 * u, 2 * u - 1);
  let endS = -1;
  let endV = NEG;
  for (const s of ends) if (s >= 0 && prev[s] > endV) [endV, endS] = [prev[s], s];
  if (endS < 0 || endV === NEG) return null;

  const segs = new Array(U).fill(null);
  let s = endS;
  for (let t = T - 1; t >= 0; t--) {
    if (s % 2 === 1) {
      const u = (s - 1) / 2;
      if (!segs[u]) segs[u] = { start: t, end: t };
      else segs[u].start = t;
    }
    if (t > 0) s = back[t * S + s];
  }
  return segs;
}

/**
 * @param {Float32Array|number[]} logits T×V（行优先）
 * @param {{word:string, phones:string[]|null}[]} words
 * @param {Record<string, number>} vocab
 * @param {{frameSec?:number, warn?:number, bad?:number, blank?:number}} [opts]
 */
function scorePronunciation(logits, T, V, words, vocab, opts = {}) {
  const { frameSec = 0.02, warn = 0.5, bad = 0.2, blank = 0 } = opts;
  const lp = logSoftmax(logits, T, V);
  const units = buildUnits(words, vocab, { blank });
  const segs = align(lp, T, V, units, { blank });
  const idToTok = Object.fromEntries(Object.entries(vocab).map(([k, v]) => [v, k]));
  const out = words.map((w) => ({
    word: w.word,
    phones: (w.phones || []).map((p) => ({ phone: p, score: null, heard: null, start: null, end: null })),
    score: null,
    known: !!(w.phones && w.phones.length),
  }));
  if (!segs) return { ok: false, words: out, score: null };

  units.forEach((unit, u) => {
    const seg = segs[u];
    if (unit.wildcard || !unit.members.length) return;
    let conf = null;
    let heard = null;
    if (seg) {
      let wsum = 0;
      let tsum = 0;
      const mass = new Map();
      for (let t = seg.start; t <= seg.end; t++) {
        const pb = Math.exp(lp[t * V + blank]);
        const w = Math.max(1e-6, 1 - pb);
        let pt = 0;
        for (const id of unit.ids) pt += Math.exp(lp[t * V + id]);
        tsum += w * Math.min(1, pt / w);
        wsum += w;
        for (let v = 0; v < V; v++) {
          if (v === blank || unit.ids.includes(v)) continue;
          const p = Math.exp(lp[t * V + v]);
          if (p > 0.02) mass.set(v, (mass.get(v) || 0) + p);
        }
      }
      conf = wsum > 0 ? tsum / wsum : 0;
      if (conf < warn && mass.size) {
        const [id] = [...mass.entries()].sort((a, b) => b[1] - a[1])[0];
        heard = idToTok[id] || null;
      }
    }
    for (const m of unit.members) {
      const p = out[m.w].phones[m.i];
      // 被跳过的可选音素（吞音）不评分
      p.score = conf === null ? null : Math.round(conf * 100);
      p.heard = heard;
      p.level = conf === null ? 'skip' : conf >= warn ? 'good' : conf >= bad ? 'warn' : 'bad';
      if (seg) {
        p.start = +(seg.start * frameSec).toFixed(2);
        p.end = +((seg.end + 1) * frameSec).toFixed(2);
      }
    }
  });
  const all = [];
  for (const w of out) {
    const sc = w.phones.map((p) => p.score).filter((x) => x !== null);
    w.score = sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : null;
    all.push(...sc);
  }
  return { ok: true, words: out, score: all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : null };
}

module.exports = { TARGETS, R_COMBOS, buildUnits, logSoftmax, align, scorePronunciation };
