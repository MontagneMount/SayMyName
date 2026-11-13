/**
 * 2.6.4 界面多语言：极简 i18n（不引入新依赖）。
 * 约定：中文原文就是 key（gettext 风格），缺译时直接显示中文；新增语言只要加一个 locales/<lang>.json 并在 LANGS 里登记。
 * 参数用 {name} 占位：t('{n} 句', { n: 3 })。
 */
import { useStore } from '../store.js';
import en from './locales/en.json';
import { translate } from './translate.js';

export { translate };

export const LANGS = [
  { key: 'zh-CN', label: '简体中文' },
  { key: 'en', label: 'English' },
];
const LOCALES = { en };

let lang = 'zh-CN';

export function setLang(l) {
  lang = LOCALES[l] ? l : 'zh-CN';
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
  return lang;
}
export const getLang = () => lang;

export function t(s, params) {
  return translate(LOCALES[lang], s, params);
}

/** 组件里用：订阅界面语言，切换后立即重绘 */
export function useT() {
  const l = useStore((st) => (st.settings && st.settings.uiLang) || 'zh-CN');
  if (l !== lang) setLang(l);
  return t;
}
