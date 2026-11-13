/**
 * 离线词典：ECDICT 精简版（skywind3000/ECDICT，MIT），由 scripts/build-dict.mjs 生成。
 * 第一次用到时才把 resources/dict/ecdict-lite.json.gz 解压进内存（约 6 万词条）。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

/** 考试词表：tag → 显示名。收词口径来自 ECDICT 作者整理，和官方大纲不完全一致。 */
const WORDLISTS = [
  { tag: 'zk', name: '中考' },
  { tag: 'gk', name: '高考' },
  { tag: 'cet4', name: '大学英语四级' },
  { tag: 'cet6', name: '大学英语六级' },
  { tag: 'ky', name: '考研' },
  { tag: 'ielts', name: '雅思' },
  { tag: 'toefl', name: '托福' },
  { tag: 'gre', name: 'GRE' },
];

const POS_RE = /^(n|v|vt|vi|adj|a|adv|ad|prep|conj|pron|int|interj|num|art|aux|abbr|det)\./;
const POS_NORMAL = { vt: 'v', vi: 'v', a: 'adj', ad: 'adv', interj: 'int' };

function candidates() {
  const list = [];
  if (process.env.ECDICT_FILE) list.push(process.env.ECDICT_FILE);
  if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'dict', 'ecdict-lite.json.gz'));
  list.push(path.join(__dirname, '..', '..', 'resources', 'dict', 'ecdict-lite.json.gz'));
  return list;
}

let db = null; // { map: Map<lower, entry>, byTag: Map<tag, entry[]>, lemmaOf: Map<inflected, lemma> }
let loadError = null;

/** 把一行数组转成对象 */
function toEntry(fields, row) {
  const e = {};
  fields.forEach((f, i) => (e[f] = row[i]));
  e.tags = e.tag ? String(e.tag).split(' ').filter(Boolean) : [];
  e.lines = String(e.translation || '')
    .split('\n')
    .filter(Boolean);
  e.posList = posOfLines(e.lines);
  return e;
}

/** 从中文释义行的前缀（n. / v. / adj.）取词性 */
function posOfLines(lines) {
  const out = [];
  for (const l of lines) {
    const m = String(l).trim().match(POS_RE);
    if (!m) continue;
    const p = POS_NORMAL[m[1]] || m[1];
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

/** ECDICT 的音标用西里尔字母 ә 和 ' , 标重音，统一成 IPA 的 ə ˈ ˌ */
function normalizePhonetic(p) {
  return String(p || '')
    .replace(/ә/g, 'ə')
    .replace(/'/g, 'ˈ')
    .replace(/,/g, 'ˌ')
    .trim();
}

/** 解析 exchange 字段：p:过去式 d:过去分词 i:现在分词 3:三单 r:比较级 t:最高级 s:复数 0:原形 1:原形的变换类型 */
function parseExchange(ex) {
  const out = {};
  for (const part of String(ex || '').split('/')) {
    const i = part.indexOf(':');
    if (i > 0) out[part.slice(0, i)] = part.slice(i + 1);
  }
  return out;
}

function load(file) {
  if (db) return db;
  if (loadError && !file) return null;
  const tried = file ? [file] : candidates();
  for (const f of tried) {
    try {
      if (!fs.existsSync(f)) continue;
      const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8'));
      const map = new Map();
      const byTag = new Map();
      const lemmaOf = new Map();
      for (const row of data.rows) {
        const e = toEntry(data.fields, row);
        map.set(e.word.toLowerCase(), e);
        for (const t of e.tags) {
          if (!byTag.has(t)) byTag.set(t, []);
          byTag.get(t).push(e);
        }
      }
      // 变形 → 原形（studies → study），给查词和填空题用
      for (const e of map.values()) {
        const x = parseExchange(e.exchange);
        for (const k of ['p', 'd', 'i', '3', 's', 'r', 't']) {
          if (!x[k]) continue;
          for (const form of x[k].split(',')) {
            const f2 = form.trim().toLowerCase();
            if (f2 && f2 !== e.word.toLowerCase() && !lemmaOf.has(f2)) lemmaOf.set(f2, e.word.toLowerCase());
          }
        }
      }
      db = { map, byTag, lemmaOf, file: f, size: map.size };
      loadError = null;
      return db;
    } catch (e) {
      loadError = e;
    }
  }
  if (!loadError) loadError = new Error('找不到离线词典文件 ecdict-lite.json.gz');
  return null;
}

/** 测试用：换一个词典文件或清空缓存 */
function _reset() {
  db = null;
  loadError = null;
}

function available() {
  return !!load();
}

function get(word) {
  const d = load();
  if (!d) return null;
  return (
    d.map.get(
      String(word || '')
        .toLowerCase()
        .trim(),
    ) || null
  );
}

/** 原形：自身是词条且不是别的词的变形时返回自身 */
function lemma(word) {
  const d = load();
  const k = String(word || '')
    .toLowerCase()
    .trim();
  if (!d || !k) return k;
  const e = d.map.get(k);
  if (e) {
    const x = parseExchange(e.exchange);
    if (x['0'] && d.map.has(x['0'].toLowerCase())) return x['0'].toLowerCase();
    return k;
  }
  return d.lemmaOf.get(k) || k;
}

/** 一个词的所有变形（含自身），填空题挖空用 */
function forms(word) {
  const base = lemma(word);
  const e = get(base);
  const set = new Set([String(word || '').toLowerCase(), base]);
  if (e) {
    const x = parseExchange(e.exchange);
    for (const k of ['p', 'd', 'i', '3', 's', 'r', 't']) {
      if (x[k]) x[k].split(',').forEach((f) => f.trim() && set.add(f.trim().toLowerCase()));
    }
  }
  set.delete('');
  return [...set];
}

/**
 * 离线查词：返回和 dict.lookup 同样形状的对象，查不到返回 null。
 * 变形词（went）会回落到原形（go）的释义，并在 lemma 字段里注明。
 */
function lookup(word) {
  const k = String(word || '')
    .toLowerCase()
    .trim();
  if (!k) return null;
  let e = get(k);
  let lem = k;
  if (!e || !e.lines.length) {
    lem = lemma(k);
    e = lem !== k ? get(lem) : e;
  }
  if (!e || !e.lines.length) return null;
  const ph = e.phonetic ? `/${normalizePhonetic(e.phonetic)}/` : '';
  return {
    word: k,
    lemma: lem !== k ? lem : undefined,
    zh: e.lines.slice(0, 2).join('；'),
    pos: e.posList[0] || '',
    phonetic: ph,
    phoneticUk: ph,
    phoneticUs: '',
    defs: e.lines,
    example: '',
    exampleZh: '',
    synonyms: [],
    tags: e.tags,
    collins: e.collins || 0,
    oxford: !!e.oxford,
    frq: e.frq || 0,
    source: 'ecdict',
  };
}

/** 某个词表的全部词（按词频排序，常用词在前） */
function listByTag(tag) {
  const d = load();
  if (!d) return [];
  const arr = (d.byTag.get(tag) || []).slice();
  const rank = (e) => e.frq || e.bnc || 1e9;
  arr.sort((a, b) => rank(a) - rank(b) || a.word.localeCompare(b.word));
  return arr.map((e) => e.word);
}

function wordlists() {
  const d = load();
  return WORDLISTS.map((w) => ({ ...w, count: d ? (d.byTag.get(w.tag) || []).length : 0 }));
}

/** 词频排名（越小越常用；查不到返回 Infinity），给 vocab.rankWords 之类用 */
function freqRank(word) {
  const e = get(word) || get(lemma(word));
  if (!e) return Infinity;
  return e.frq || e.bnc || Infinity;
}

/**
 * 找干扰项（规划 2.3.2）：同词性、同词表、词频相近的词，排除目标词本身及其变形。
 * @returns {string[]}
 */
function similarWords(word, { n = 3, exclude = [] } = {}) {
  const d = load();
  if (!d) return [];
  const target = get(word) || get(lemma(word));
  const ban = new Set([...forms(word), ...exclude.map((x) => String(x).toLowerCase())]);
  const pos = target ? target.posList[0] : null;
  const tag = target && target.tags.length ? target.tags[0] : 'cet4';
  const pool = d.byTag.get(tag) || d.byTag.get('cet4') || [];
  const r0 = target ? target.frq || target.bnc || 20000 : 20000;
  const scored = [];
  for (const e of pool) {
    const w = e.word.toLowerCase();
    if (ban.has(w) || w.includes(' ') || !e.lines.length) continue;
    if (pos && e.posList[0] !== pos) continue;
    const r = e.frq || e.bnc || 20000;
    scored.push([Math.abs(Math.log((r + 1) / (r0 + 1))), w]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  // 在最接近的 40 个里随机取，避免每次都一样
  const top = scored.slice(0, Math.max(n * 8, 40)).map((x) => x[1]);
  const out = [];
  while (top.length && out.length < n) out.push(top.splice(Math.floor(Math.random() * top.length), 1)[0]);
  return out;
}

module.exports = {
  WORDLISTS,
  load,
  available,
  get,
  lookup,
  lemma,
  forms,
  listByTag,
  wordlists,
  freqRank,
  similarWords,
  parseExchange,
  normalizePhonetic,
  posOfLines,
  _reset,
};
