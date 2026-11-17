/**
 * 3.2 网页版朗读：用浏览器自带的语音合成（Web Speech API，免费、不联网也能用系统音色）。
 * 桌面版仍用 Edge 神经音色。没有 speechSynthesis 或一直不触发 onend 时，按字数估算的时间兜底结束，免得跟读流程卡住。
 */
let timer = null;

export const LANG_TAGS = { en: 'en-GB', ja: 'ja-JP' };

export function speak(text, { lang = 'en', rate = 1, onEnd = null } = {}) {
  cancel();
  const done = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (onEnd) onEnd();
  };
  const ss = typeof window !== 'undefined' ? window.speechSynthesis : null;
  const guess = Math.min(30, 1.5 + String(text).length / (lang === 'en' ? 14 : 6) / (rate || 1)) * 1000;
  if (typeof window !== 'undefined') window.__msSpeechLast = { text: String(text), lang, rate };
  timer = setTimeout(done, guess + 1500);
  if (!ss || typeof SpeechSynthesisUtterance === 'undefined') return;
  const u = new SpeechSynthesisUtterance(String(text));
  u.lang = LANG_TAGS[lang] || lang;
  u.rate = rate || 1;
  const v = ss.getVoices().find((x) => x.lang && x.lang.toLowerCase().startsWith(lang));
  if (v) u.voice = v;
  u.onend = done;
  u.onerror = done;
  ss.speak(u);
}

export function cancel() {
  if (timer) clearTimeout(timer);
  timer = null;
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel();
  } catch (_) {
    /* 忽略 */
  }
}
