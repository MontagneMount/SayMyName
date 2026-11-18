/**
 * 背词题型（规划 2.3.2）：纯函数，方便单元测试。
 * 题型：spell 拼写（原有流程）、en2zh 英选中、zh2en 中选英、listen 听音选词、cloze 例句填空、mix 混合。
 */

export const QUIZ_TYPES = [
  { key: 'spell', label: '认词 + 拼写' },
  { key: 'en2zh', label: '英选中' },
  { key: 'zh2en', label: '中选英' },
  { key: 'listen', label: '听音选词' },
  { key: 'cloze', label: '例句填空' },
  { key: 'mix', label: '混合' },
];

/** 可复现的随机数（测试用）；不传种子就用 Math.random */
export function makeRng(seed) {
  if (seed == null) return Math.random;
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 中文释义取第一条、去掉词性后的前几个义项，选项里不要太长 */
export function shortZh(zh) {
  const first = String(zh || '')
    .split(/[\n；;]/)
    .map((s) => s.trim())
    .filter(Boolean)[0];
  if (!first) return '';
  // 去掉词性前缀（n. / vt. / adj.）和后面跟着的其它词性义项：词性会泄露答案（干扰项多半是另一种词性）
  const body = first
    .replace(/^\s*(?:[a-z]{1,6}\.\s*)+/i, '')
    .split(/\s+[a-z]{1,6}\.\s/i)[0]
    .trim();
  const parts = (body || first).split(/[,，]/).map((s) => s.trim());
  return parts.slice(0, 3).join('，');
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 例句挖空：把目标词及其变形（studies → study）换成 ____。
 * @param {string} sentence
 * @param {string[]} forms 目标词的全部形式（含原形）
 * @returns {{ text: string, answer: string } | null} 句子里找不到目标词时返回 null
 */
export function makeCloze(sentence, forms) {
  const s = String(sentence || '');
  const list = [...new Set((forms || []).map((f) => String(f).toLowerCase()).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  if (!s || !list.length) return null;
  const re = new RegExp(`\\b(${list.map(escapeRe).join('|')})\\b`, 'i');
  const m = s.match(re);
  if (!m) return null;
  return { text: s.slice(0, m.index) + '____' + s.slice(m.index + m[0].length), answer: m[0] };
}

/** 干扰项清洗：去掉目标词及其变形、去重、去掉没有中文的（英选中要用中文） */
export function cleanDistractors(target, list, { n = 3, needZh = false, forms = [] } = {}) {
  const ban = new Set([String(target || '').toLowerCase(), ...forms.map((f) => String(f).toLowerCase())]);
  const seenWord = new Set();
  const seenZh = new Set();
  const out = [];
  for (const d of list || []) {
    const w = String((d && d.word) || '').toLowerCase();
    if (!w || ban.has(w) || seenWord.has(w)) continue;
    const zh = shortZh(d.zh);
    if (needZh && (!zh || seenZh.has(zh))) continue;
    seenWord.add(w);
    if (zh) seenZh.add(zh);
    out.push({ word: w, zh });
    if (out.length >= n) break;
  }
  return out;
}

/** mix 模式下按题目条件挑题型：没有例句就不出填空题，没有中文就不出英选中/中选英 */
export function pickType(setting, { hasSentence = false, hasZh = true } = {}, rng = Math.random) {
  const ok = (k) => (k === 'cloze' ? hasSentence : k === 'en2zh' || k === 'zh2en' ? hasZh : true);
  if (setting && setting !== 'mix') return ok(setting) ? setting : hasZh ? 'en2zh' : 'listen';
  const pool = ['en2zh', 'zh2en', 'listen', 'cloze', 'spell'].filter(ok);
  return pool[Math.floor(rng() * pool.length)];
}

/**
 * 生成一道选择题。
 * @param {{ word: string, zh: string, sentence?: string, forms?: string[] }} target
 * @param {'en2zh'|'zh2en'|'listen'|'cloze'} kind
 * @param {{ word: string, zh: string }[]} distractors 已清洗的干扰项（至少 1 个）
 * @returns {{ kind, prompt, options: { label: string, word: string, correct: boolean }[], answer: number, cloze?: object } | null}
 */
export function buildQuestion(target, kind, distractors, rng = Math.random) {
  const word = String(target.word || '').toLowerCase();
  const zh = shortZh(target.zh);
  const ds = cleanDistractors(word, distractors, { n: 3, needZh: kind === 'en2zh', forms: target.forms || [] });
  if (!ds.length) return null;
  let prompt;
  let cloze;
  const labelOf = (x) => (kind === 'en2zh' ? x.zh : x.word);
  if (kind === 'en2zh') prompt = word;
  else if (kind === 'zh2en') prompt = zh;
  else if (kind === 'listen')
    prompt = word; // 界面上不显示，只用来播放
  else if (kind === 'cloze') {
    cloze = makeCloze(target.sentence, target.forms && target.forms.length ? target.forms : [word]);
    if (!cloze) return null;
    prompt = cloze.text;
  } else return null;
  if (kind !== 'listen' && !prompt) return null;
  const options = shuffle(
    [
      { label: kind === 'en2zh' ? zh : word, word, correct: true },
      ...ds.map((d) => ({ label: labelOf(d), word: d.word, correct: false })),
    ],
    rng,
  );
  return { kind, prompt, options, answer: options.findIndex((o) => o.correct), cloze };
}
