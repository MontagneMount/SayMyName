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

/** 系统语音名字太长（Microsoft Ava Online (Natural) - English (United States)），只留人名部分 */
export function shortVoiceName(name) {
  const s = String(name || '')
    .replace(/^(Microsoft|Google|Apple)\s+/i, '')
    .replace(/\s+-\s+.*$/, '')
    .replace(/\s*\bOnline\b/i, '')
    .replace(/\s*\(Natural\)/i, '')
    .trim();
  return s || String(name || '');
}

/** 语言代码 → 和桌面端一样的口音名；没列到的保留代码 */
export const WEB_ACCENTS = {
  'en-GB': '英音',
  'en-US': '美音',
  'en-AU': '澳音',
  'en-CA': '加音',
  'en-IE': '爱尔兰音',
  'en-NZ': '新西兰音',
  'en-ZA': '南非音',
  'en-IN': '印度音',
  'ja-JP': '日语',
};
const ACCENT_ORDER = ['en-GB', 'en-US', 'en-AU', 'en-CA', 'en-IE', 'en-NZ', 'en-ZA', 'en-IN', 'ja-JP'];
const normTag = (l) => {
  const [a, b] = String(l || '')
    .replace('_', '-')
    .split('-');
  return b ? `${a.toLowerCase()}-${b.toUpperCase()}` : a.toLowerCase();
};

/**
 * 网页版音色下拉的分组（Q80）：只留素材语言的语音，按口音分组（英音、美音在前），名字缩短；
 * 默认只列常见口音、每组最多 cap 个（本机语音优先），当前选中的一定在；showAll 时全列。
 * 返回 { groups: [{ accent, code, list }], hidden }，hidden 是被收起的语音数。
 */
export function groupWebVoices(voices, lang = 'en', { showAll = false, current = '', cap = 6 } = {}) {
  const mine = voicesForLang(voices, lang);
  const by = {};
  for (const v of mine) {
    const code = normTag(v.lang);
    (by[code] = by[code] || []).push({ ...v, label: shortVoiceName(v.label) });
  }
  const codes = Object.keys(by).sort((a, b) => {
    const ia = ACCENT_ORDER.indexOf(a);
    const ib = ACCENT_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  let hidden = 0;
  const groups = [];
  for (const code of codes) {
    const list = by[code].slice().sort((a, b) => (a.tag === b.tag ? 0 : a.tag === '本机' ? -1 : 1));
    const common = !!WEB_ACCENTS[code];
    let keep = showAll ? list : common ? list.slice(0, cap) : [];
    const cur = list.find((v) => v.name === current);
    if (cur && !keep.includes(cur)) keep = [...keep, cur];
    hidden += list.length - keep.length;
    if (keep.length) groups.push({ accent: WEB_ACCENTS[code] || code, code, list: keep });
  }
  return { groups, hidden };
}
