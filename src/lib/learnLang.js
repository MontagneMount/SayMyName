/** 3.6 学习语言选项（界面用）；和 electron/lib/lang.js 的 LANGS 对应，英语是默认 */
export const LEARN_LANGS = [
  { code: 'en', label: '英语' },
  { code: 'ja', label: '日语（试验）' },
];
export const learnLangLabel = (code) => (LEARN_LANGS.find((l) => l.code === code) || LEARN_LANGS[0]).label;

/** 3.6 非英语素材可选的配音音色（Edge 神经音色，免费）；英语素材仍用原来的整套英语音色 */
export const LANG_VOICES = {
  ja: [
    { name: 'ja-JP-NanamiNeural', label: 'Nanami', gender: '女', accent: '日语', tag: '清晰自然，默认' },
    { name: 'ja-JP-KeitaNeural', label: 'Keita', gender: '男', accent: '日语', tag: '' },
  ],
};

/** 这篇素材实际用的配音音色：英语素材 = 设置里的 voice（不变）；日语素材 = 设置里的 jaVoice，没有就用默认日语音色 */
export function voiceForDoc(doc, settings) {
  const s = settings || {};
  const lang = doc && doc.lang;
  if (!lang || !LANG_VOICES[lang]) return s.voice;
  const v = s[lang + 'Voice'];
  return v && String(v).startsWith(lang + '-') ? v : LANG_VOICES[lang][0].name;
}

/** 句子显示模式按钮名：英语「中英 / 英文」，其他语言「中日 / 原文」 */
export function modeLabel(key, label, lang) {
  if (lang === 'ja' && key === 'both') return '中日';
  if (lang && lang !== 'en' && key === 'en') return '原文';
  return label;
}
