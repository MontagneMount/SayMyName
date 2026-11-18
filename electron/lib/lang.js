/**
 * 3.6 多语种第一步：「学习语言」参数。所有和语言有关的处理（断句、分词、评分、识别模型、配音音色）都接收 lang，
 * 默认 'en'，英语的行为和以前完全一样；日语（ja）是下一个要支持的语言（Q71），先把断句、分词、评分的基础打好。
 */
const LANGS = {
  en: { code: 'en', name: 'English', spaced: true, asrModel: 'Xenova/whisper-small.en', voicePrefix: 'en-' },
  ja: {
    code: 'ja',
    name: '日本語',
    spaced: false,
    asrModel: 'Xenova/whisper-small',
    voicePrefix: 'ja-',
    defaultVoice: 'ja-JP-NanamiNeural',
  },
};

const normLang = (l) => (l && LANGS[String(l).toLowerCase()] ? String(l).toLowerCase() : 'en');
const langInfo = (l) => LANGS[normLang(l)];

let segCache = new Map();
function segmenter(lang) {
  if (!segCache.has(lang)) segCache.set(lang, new Intl.Segmenter(lang, { granularity: 'word' }));
  return segCache.get(lang);
}

/** 不用空格分词的语言：用 Intl.Segmenter 切词（Node 20 / Electron 33 内置），只保留像词的片段 */
function segmentWords(text, lang) {
  const s = String(text || '').normalize('NFKC');
  return [...segmenter(normLang(lang)).segment(s)].filter((x) => x.isWordLike).map((x) => x.segment.toLowerCase());
}

const OPEN = '「『（(“';
const CLOSE = '」』）)”';
const TERM = '。！？!?…';

/** 日语等：按句末标点（。！？）和换行断句；引号括号里的句末标点不断（「本当？」と聞いた。是一句），句末的收尾括号跟着前一句 */
function splitSentencesCjk(input) {
  const text = String(input || '').replace(/\r\n?/g, '\n');
  const out = [];
  for (const line of text.split(/\n+/)) {
    let buf = '';
    let depth = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      buf += ch;
      if (OPEN.includes(ch)) depth++;
      else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
      else if (TERM.includes(ch) && depth === 0) {
        while (i + 1 < line.length && (TERM.includes(line[i + 1]) || CLOSE.includes(line[i + 1]))) buf += line[++i];
        out.push(buf);
        buf = '';
      }
    }
    out.push(buf);
  }
  return out.map((x) => x.replace(/[ \t\u3000]+/g, ' ').trim()).filter((x) => x && /[\p{L}\p{N}]/u.test(x));
}

/**
 * 3.6 第二步：按学习语言选识别模型 / 识别语言 / 配音音色。英语一律原样返回（默认行为不变）。
 * 其他语言：设置里的模型若是只认英语的 *.en 模型，换成该语言的多语种模型；音色不是该语言的就换成默认音色。
 */
function asrModelFor(lang, configured) {
  const l = normLang(lang);
  if (l === 'en') return configured;
  if (configured && !/\.en$/i.test(configured)) return configured;
  return LANGS[l].asrModel;
}
const asrLanguageFor = (lang) => (normLang(lang) === 'en' ? undefined : normLang(lang));
function voiceFor(lang, voice) {
  const l = normLang(lang);
  if (l === 'en') return voice;
  return voice && String(voice).startsWith(LANGS[l].voicePrefix) ? voice : LANGS[l].defaultVoice;
}
/** 写进素材的语言字段：英语不写（老素材、英语素材数据结构完全不变） */
const docLangField = (lang) => (normLang(lang) === 'en' ? {} : { lang: normLang(lang) });

module.exports = {
  LANGS,
  normLang,
  langInfo,
  segmentWords,
  splitSentencesCjk,
  asrModelFor,
  asrLanguageFor,
  voiceFor,
  docLangField,
};
