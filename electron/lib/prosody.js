/**
 * 1.3.3 连读、弱读、失爆、语调标注（规则引擎，提示性标注）
 * annotate(text) → { words: [{ text, core, link, weak, elide, flap, stress }], tone: 'rise' | 'fall' | null }
 * - 连读 link：这个词以辅音结尾、下一个词以元音开头，中间没有标点
 * - 弱读 weak：功能词（a / the / to / of / and / can …）不在句末、后面没有标点
 * - 失爆 elide：以 p b t d k g 结尾，下一个词以爆破音或鼻音开头
 * - 闪音 flap（美式）：元音 + t + （下一个词）元音，比如 get it / a lot of
 * - 重读 stress：实词（不是功能词）
 * - 语调 tone：问句里 wh 开头的降调、一般疑问句升调；陈述句和感叹句降调
 * 音标用 CMUdict（g2p.phonesOf），查不到时按拼写估计。
 */
const g2p = require('./pron/g2p');

const FUNCTION_WORDS = new Set(
  (
    'a an the to of and or but as at for from in on by with than that them him her his their our your its us ' +
    'can could have has had do does did was were is are am be been being would will shall should must just some ' +
    'there you he she we they i me my'
  ).split(' '),
);
/** 这些功能词不弱读（否定、疑问词、指示用法常重读） */
const NEVER_WEAK = new Set(['not', "n't", 'no', 'what', 'where', 'when', 'who', 'why', 'how', 'which', 'whose']);
const WH = /^(what|where|when|who|whom|whose|why|how|which)\b/i;
const PLOSIVES = new Set(['P', 'B', 'T', 'D', 'K', 'G']);
const NASALS = new Set(['M', 'N']);
const isVowelPhone = (p) => /\d$/.test(p || '');

/** 拼写估计：返回 { first, last }（ARPAbet 风格的粗略首尾音） */
function guessEnds(core) {
  const w = core.toLowerCase();
  const VOW = 'aeiou';
  let first;
  if (/^(hour|honest|honou?r|heir)/.test(w)) first = 'AW1';
  else if (/^(uni|use|usu|eu|one|once)/.test(w)) first = w.startsWith('o') ? 'W' : 'Y';
  else first = VOW.includes(w[0]) ? 'AH1' : w[0].toUpperCase();
  let last;
  const end = w[w.length - 1];
  if (/[aeiou]y$|ow$|aw$|ew$/.test(w)) last = 'OW1';
  else if (end === 'y' || end === 'o' || end === 'a' || end === 'i' || end === 'u') last = 'IY0';
  else if (end === 'e' && w.length > 2 && !VOW.includes(w[w.length - 2])) {
    last = w.length <= 3 ? 'IY1' : w[w.length - 2].toUpperCase();
  } else if (/(ck|k)$/.test(w)) last = 'K';
  else last = end.toUpperCase();
  return { first, last };
}

function endsOf(core, phonesOf) {
  const ph = phonesOf ? phonesOf(core) : null;
  if (ph && ph.length) return { first: ph[0], last: ph[ph.length - 1], beforeLast: ph[ph.length - 2] || '' };
  const g = guessEnds(core);
  return { ...g, beforeLast: /[aeiou]/i.test(core.slice(-2, -1)) ? 'AH0' : '' };
}

function annotate(text, { phonesOf = g2p.phonesOf } = {}) {
  const tokens = String(text || '')
    .split(/\s+/)
    .filter(Boolean);
  const words = tokens.map((t) => {
    const m = t.match(/^([^A-Za-z']*)([A-Za-z][A-Za-z'-]*)?(.*)$/);
    const core = (m && m[2]) || '';
    return { text: t, core, trail: (m && m[3]) || '', lead: (m && m[1]) || '' };
  });
  const lower = words.map((w) => w.core.toLowerCase());
  const ends = words.map((w) => (w.core ? endsOf(w.core, phonesOf) : null));
  const out = words.map((w, i) => {
    const next = words[i + 1];
    const brk = !next || /[,.;:!?—–)"]/.test(w.trail) || /^[("]/.test(next.lead) || !next.core || !w.core;
    const lw = lower[i];
    const fn = FUNCTION_WORDS.has(lw) && !NEVER_WEAK.has(lw);
    const last = ends[i] && ends[i].last;
    const nextFirst = !brk && ends[i + 1] ? ends[i + 1].first : '';
    const link = !brk && !!last && !isVowelPhone(last) && isVowelPhone(nextFirst) && last !== 'HH';
    const elide = !brk && PLOSIVES.has(last) && (PLOSIVES.has(nextFirst) || NASALS.has(nextFirst));
    const flap = !brk && last === 'T' && isVowelPhone(ends[i].beforeLast) && isVowelPhone(nextFirst);
    return {
      text: w.text,
      core: w.core,
      link,
      weak: fn && !brk && i < words.length - 1,
      elide,
      flap,
      stress: !!w.core && !FUNCTION_WORDS.has(lw),
    };
  });
  const t = String(text || '').trim();
  const tone = /\?["')]*$/.test(t) ? (WH.test(t) ? 'fall' : 'rise') : /[.!]["')]*$/.test(t) ? 'fall' : null;
  return { words: out, tone };
}

module.exports = { annotate, guessEnds, FUNCTION_WORDS };
