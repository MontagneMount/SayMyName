/**
 * 3.2 网页版朗读：用浏览器自带的语音合成（Web Speech API，免费、不联网也能用系统音色）。
 * 桌面版仍用 Edge 神经音色。没有 speechSynthesis 或一直不触发 onend 时，按字数估算的时间兜底结束，免得跟读流程卡住。
 */
let timer = null;

export const LANG_TAGS = { en: 'en-GB', ja: 'ja-JP' };

export function speak(text, { lang = 'en', rate = 1, voice = '', onEnd = null } = {}) {
  cancel();
  const done = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (onEnd) onEnd();
  };
  const ss = typeof window !== 'undefined' ? window.speechSynthesis : null;
  const guess = Math.min(30, 1.5 + String(text).length / (lang === 'en' ? 14 : 6) / (rate || 1)) * 1000;
  if (typeof window !== 'undefined') window.__msSpeechLast = { text: String(text), lang, rate, voice };
  timer = setTimeout(done, guess + 1500);
  if (!ss || typeof SpeechSynthesisUtterance === 'undefined') return;
  const u = new SpeechSynthesisUtterance(String(text));
  u.lang = LANG_TAGS[lang] || lang;
  u.rate = rate || 1;
  const all = ss.getVoices();
  const v =
    (voice && all.find((x) => x.voiceURI === voice)) ||
    all.find((x) => x.lang && x.lang.toLowerCase().startsWith(lang));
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

/** 3.2 网页版音色：浏览器 / 系统里能用的语音（Q77）；语音列表是异步加载的，最多等 1.5 秒 */
export async function listVoices({ timeout = 1500 } = {}) {
  const ss = typeof window !== 'undefined' ? window.speechSynthesis : null;
  if (!ss) return [];
  let list = ss.getVoices();
  if (!list.length) {
    await new Promise((resolve) => {
      const t = setTimeout(resolve, timeout);
      ss.addEventListener(
        'voiceschanged',
        () => {
          clearTimeout(t);
          resolve();
        },
        { once: true },
      );
    });
    list = ss.getVoices();
  }
  return list.map(toWebVoice);
}

/** 统一成和桌面端音色列表一样的形状：accent 用语言代码分组 */
export function toWebVoice(v) {
  return {
    name: v.voiceURI,
    label: v.name,
    gender: '',
    accent: v.lang,
    tag: v.localService ? '本机' : '在线',
    lang: v.lang,
  };
}

/** 只留和素材语言一致的语音（en → en-*，ja → ja-*） */
export function voicesForLang(list, lang = 'en') {
  return (list || []).filter((v) =>
    String(v.lang || '')
      .toLowerCase()
      .startsWith(lang),
  );
}

export const webVoiceKey = (lang) => 'webVoice_' + (lang || 'en');
