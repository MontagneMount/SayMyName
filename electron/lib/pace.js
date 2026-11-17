/**
 * 2.1.3 语速与停顿分析
 * 输入 ffmpeg silencedetect 的静音段和参考句，输出你的语速、参考语速和每处停顿落在哪两个词之间、是否合理。
 * 跟读录音没有词级时间戳（短录音整段识别），停顿位置按「有声时间按词长比例分配」估算：
 * 每个词的权重 ≈ 字母数 + 1，停顿前已经说过的有声时间对应到最近的词边界。
 * 合理停顿：前一个词带标点，或者后一个词是连词 / 关系词 / 常见介词（意群边界启发式）；其余算意群内部的不当停顿。
 */

const BREAK_BEFORE = new Set(
  (
    'and but or so because which who whom whose that when while where if although though unless until since before after ' +
    'as than then however whether in on at with for from into about during through without under over between after ' +
    'like by to around across behind near'
  ).split(/\s+/),
);
// 这些词后面几乎总接着同一意群（冠词、物主代词、助动词…），在它们后面停顿一定不自然
const NO_BREAK_AFTER = new Set(
  'a an the my your his her its our their this these those to of very more most is are was were be been am will would can could should must do does did have has had not'.split(
    /\s+/,
  ),
);

const EDGE = 0.08; // 录音开头 / 结尾的静音不算停顿
const MIN_PAUSE = 0.25;

const HIRA = /^[\u3041-\u309f]+$/;
const JA_PUNCT_END = /[、。！？!?,，」』）)…]$/;
// 文节末尾是这些助词 / 接续形时，后面停顿自然（日语的「意群边界」）
const JA_BREAK_AFTER = /(が|は|を|に|で|と|も|へ|から|まで|より|て|で|ば|けど|けれど|ので|のに|し|たら|なら)$/;

/** 3.6 日语：按文节切（纯平假名的词并到前一块），标点跟着前一块；word 是去掉标点的文字 */
function tokenizeJa(text) {
  const seg = new Intl.Segmenter('ja', { granularity: 'word' });
  const out = [];
  let pre = '';
  for (const x of seg.segment(String(text || ''))) {
    const last = out[out.length - 1];
    if (!x.isWordLike) {
      // 开括号跟着下一块，其余标点跟着前一块
      if (/^[「『（(“]+$/.test(x.segment.trim())) pre += x.segment.trim();
      else if (last) last.raw += x.segment.trim();
      else pre += x.segment.trim();
      continue;
    }
    if (last && HIRA.test(x.segment) && !/[、。！？!?,，…]$/.test(last.raw)) {
      last.raw += x.segment;
      last.word += x.segment;
    } else {
      out.push({ raw: pre + x.segment, word: x.segment });
      pre = '';
    }
  }
  return out;
}

function classifyJa(prev, next) {
  if (!prev || !next) return 'ok';
  if (JA_PUNCT_END.test(prev.raw)) return 'ok';
  if (JA_BREAK_AFTER.test(prev.word)) return 'ok';
  return 'bad';
}

function tokenize(text) {
  return String(text || '')
    .split(/\s+/)
    .map((raw) => ({ raw, word: raw.toLowerCase().replace(/[^a-z']/g, '') }))
    .filter((t) => t.word);
}

function classify(prev, next) {
  if (!prev || !next) return 'ok';
  if (/[,.;:!?—–)"”]$/.test(prev.raw)) return 'ok';
  if (NO_BREAK_AFTER.has(prev.word)) return 'bad';
  if (BREAK_BEFORE.has(next.word)) return 'ok';
  return 'bad';
}

/**
 * @param {{silences:{start:number,end:number}[], duration:number, target:string, referenceDuration?:number, wordTimes?:{start:number,end:number}[], coverage?:number}} p
 * @returns {{ wpm:number, refWpm:number|null, speech:number, pauses:{after:number, before:string, next:string, duration:number, at:number, kind:'ok'|'bad'}[], words:string[], estimated:boolean, okCount:number, badCount:number } | null}
 */
function analyzePauses({
  silences = [],
  duration = 0,
  target = '',
  referenceDuration = 0,
  wordTimes = null,
  lang,
  coverage = 1,
} = {}) {
  const ja = lang === 'ja';
  const toks = ja ? tokenizeJa(target) : tokenize(target);
  if (!toks.length || !(duration > 0.3)) return null;
  const sil = (silences || [])
    .filter((s) => s && s.end > s.start)
    .map((s) => ({ start: Math.max(0, s.start), end: Math.min(duration, s.end) }))
    .sort((a, b) => a.start - b.start);
  const lead = sil.length && sil[0].start <= EDGE ? sil[0].end : 0;
  const lastSil = sil[sil.length - 1];
  const tail = lastSil && lastSil.end >= duration - EDGE ? duration - lastSil.start : 0;
  const inner = sil.filter((s) => s.start > EDGE && s.end < duration - EDGE && s.end - s.start >= MIN_PAUSE);
  const innerTotal = inner.reduce((a, s) => a + (s.end - s.start), 0);
  const speakSpan = Math.max(0.3, duration - lead - tail); // 从开口到说完
  const voiced = Math.max(0.2, speakSpan - innerTotal);

  const weights = toks.map((t) => t.word.length + 1);
  const totalW = weights.reduce((a, b) => a + b, 0);
  const cum = []; // cum[k] = 前 k+1 个词的权重和
  weights.reduce((a, w, i) => (cum[i] = a + w), 0);

  const pauses = [];
  let silBefore = 0;
  for (const s of inner) {
    let after;
    if (Array.isArray(wordTimes) && wordTimes.length === toks.length) {
      const mid = (s.start + s.end) / 2;
      after = wordTimes.findIndex(
        (w, i) => i < toks.length - 1 && w.end <= mid + 0.05 && wordTimes[i + 1].start >= mid - 0.05,
      );
      if (after < 0)
        after = wordTimes.reduce(
          (best, w, i) =>
            i < toks.length - 1 && Math.abs(w.end - s.start) < Math.abs(wordTimes[best].end - s.start) ? i : best,
          0,
        );
    } else {
      const spoken = Math.max(0, s.start - lead - silBefore);
      const target = (spoken / voiced) * totalW;
      after = 0;
      let bestD = Infinity;
      for (let k = 0; k < toks.length - 1; k++) {
        const d = Math.abs(cum[k] - target);
        if (d < bestD) {
          bestD = d;
          after = k;
        }
      }
    }
    silBefore += s.end - s.start;
    const dur = Math.round((s.end - s.start) * 100) / 100;
    const prev = pauses.find((p) => p.after === after);
    if (prev) {
      prev.duration = Math.round((prev.duration + dur) * 100) / 100;
      continue;
    }
    pauses.push({
      after,
      before: toks[after].raw,
      next: toks[after + 1].raw,
      duration: dur,
      at: Math.round(s.start * 100) / 100,
      kind: (ja ? classifyJa : classify)(toks[after], toks[after + 1]),
    });
  }
  pauses.sort((a, b) => a.after - b.after);

  // 日语按字/分（unit: 'cpm'），字段名沿用 wpm / refWpm，同一篇素材里口径一致
  const units = ja ? toks.reduce((a, t) => a + t.word.length, 0) : toks.length;
  // 审查 2026-11-17：漏读时只按读到的部分算语速（coverage = 读到的词或字 / 全句，来自评分）
  const cov = coverage > 0 && coverage <= 1 ? coverage : 1;
  const wpm = Math.round(((units * cov) / speakSpan) * 60);
  const refWpm = referenceDuration > 0.5 ? Math.round((units / referenceDuration) * 60) : null;
  return {
    ...(ja ? { unit: 'cpm' } : {}),
    wpm,
    refWpm,
    speech: Math.round(speakSpan * 100) / 100,
    pauses,
    words: toks.map((t) => t.raw),
    estimated: !(Array.isArray(wordTimes) && wordTimes.length === toks.length),
    okCount: pauses.filter((p) => p.kind === 'ok').length,
    badCount: pauses.filter((p) => p.kind === 'bad').length,
  };
}

/** 一篇素材的平均语速（来自跟读历史里每次的 pace.wpm） */
function averagePace(records = []) {
  const xs = records.map((r) => r && r.result && r.result.pace && r.result.pace.wpm).filter((x) => x > 0);
  if (!xs.length) return null;
  return Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);
}

module.exports = { analyzePauses, averagePace, classify, tokenize, tokenizeJa, classifyJa };
