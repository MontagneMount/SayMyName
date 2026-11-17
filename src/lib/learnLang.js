/** 3.6 学习语言选项（界面用）；和 electron/lib/lang.js 的 LANGS 对应，英语是默认 */
export const LEARN_LANGS = [
  { code: 'en', label: '英语' },
  { code: 'ja', label: '日语（试验）' },
];
export const learnLangLabel = (code) => (LEARN_LANGS.find((l) => l.code === code) || LEARN_LANGS[0]).label;
