/**
 * 单词 → 音素（规划 2.1.1）。词典是 CMUdict（美式，ARPAbet），第一次用到时解压进内存。
 * - phonesOf(word) → ['TH', 'IH1', 'NG', 'K'] 或 null（查不到）；会试几种变形（所有格、复数、-ed、-ing）
 * - toIpa(phones) → 'θɪŋk'（界面显示用，重音放在元音前：ˈ 主重音 / ˌ 次重音）
 * - PHONE_INFO：每个音素的 IPA、例词、中文提示（诊断「/θ/ 发成了 /s/」用）
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

let dict = null;
let loadError = null;

function candidates() {
  const list = [];
  if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'dict', 'cmudict.tsv.gz'));
  list.push(path.join(__dirname, '..', '..', '..', 'resources', 'dict', 'cmudict.tsv.gz'));
  return list;
}

function load(file) {
  if (dict) return dict;
  const files = file ? [file] : candidates();
  for (const f of files) {
    try {
      const text = zlib.gunzipSync(fs.readFileSync(f)).toString('utf8');
      const m = new Map();
      for (const line of text.split('\n')) {
        const i = line.indexOf('\t');
        if (i > 0) m.set(line.slice(0, i), line.slice(i + 1));
      }
      dict = m;
      return dict;
    } catch (e) {
      loadError = e;
    }
  }
  throw new Error('找不到音标词典 cmudict.tsv.gz' + (loadError ? `：${loadError.message}` : ''));
}

const norm = (w) =>
  String(w || '')
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/^[^a-z']+|[^a-z']+$/g, '');

function lookup(w) {
  const v = load().get(w);
  return v ? v.split('|').map((p) => p.split(' ')) : null;
}

/** 词尾变形：查不到时用词干的读音加上词尾 */
function inflect(w) {
  const tryStem = (stem, add) => {
    const r = lookup(stem);
    return r ? [...r[0], ...add(r[0])] : null;
  };
  const last = (ph) => ph[ph.length - 1].replace(/\d/, '');
  const sEnding = (ph) =>
    ['S', 'Z', 'SH', 'ZH', 'CH', 'JH'].includes(last(ph))
      ? ['IH0', 'Z']
      : ['P', 'T', 'K', 'F', 'TH'].includes(last(ph))
        ? ['S']
        : ['Z'];
  if (/'s$/.test(w)) return tryStem(w.slice(0, -2), sEnding);
  if (/s'$/.test(w)) return lookup(w.slice(0, -1)) && lookup(w.slice(0, -1))[0];
  if (/ies$/.test(w)) return tryStem(w.slice(0, -3) + 'y', () => ['Z']);
  if (/es$/.test(w)) return tryStem(w.slice(0, -2), sEnding) || tryStem(w.slice(0, -1), sEnding);
  if (/s$/.test(w)) return tryStem(w.slice(0, -1), sEnding);
  if (/ed$/.test(w)) {
    const ed = (ph) =>
      ['T', 'D'].includes(last(ph))
        ? ['IH0', 'D']
        : ['P', 'K', 'F', 'S', 'SH', 'CH', 'TH'].includes(last(ph))
          ? ['T']
          : ['D'];
    return tryStem(w.slice(0, -2), ed) || tryStem(w.slice(0, -1), ed);
  }
  if (/ing$/.test(w))
    return tryStem(w.slice(0, -3), () => ['IH0', 'NG']) || tryStem(w.slice(0, -3) + 'e', () => ['IH0', 'NG']);
  if (/ly$/.test(w)) return tryStem(w.slice(0, -2), () => ['L', 'IY0']);
  return null;
}

/** @returns {string[]|null} 第一种读音 */
function phonesOf(word) {
  const w = norm(word);
  if (!w) return null;
  const r = lookup(w);
  if (r) return r[0];
  return inflect(w);
}

/** 所有读音（最多 3 种） */
function allPhonesOf(word) {
  const w = norm(word);
  if (!w) return [];
  const r = lookup(w);
  if (r) return r;
  const i = inflect(w);
  return i ? [i] : [];
}

// ARPAbet → IPA（美式）。元音按重音区分 AH（ʌ / ə）和 ER（ɝ / ɚ）
const IPA = {
  AA: 'ɑ',
  AE: 'æ',
  AH: 'ʌ',
  AO: 'ɔ',
  AW: 'aʊ',
  AY: 'aɪ',
  EH: 'ɛ',
  ER: 'ɝ',
  EY: 'eɪ',
  IH: 'ɪ',
  IY: 'i',
  OW: 'oʊ',
  OY: 'ɔɪ',
  UH: 'ʊ',
  UW: 'u',
  B: 'b',
  CH: 'tʃ',
  D: 'd',
  DH: 'ð',
  F: 'f',
  G: 'ɡ',
  HH: 'h',
  JH: 'dʒ',
  K: 'k',
  L: 'l',
  M: 'm',
  N: 'n',
  NG: 'ŋ',
  P: 'p',
  R: 'r',
  S: 's',
  SH: 'ʃ',
  T: 't',
  TH: 'θ',
  V: 'v',
  W: 'w',
  Y: 'j',
  Z: 'z',
  ZH: 'ʒ',
};

function ipaOf(phone) {
  const base = phone.replace(/\d/, '');
  const stress = (phone.match(/\d/) || [''])[0];
  if (base === 'AH' && stress === '0') return 'ə';
  if (base === 'ER' && stress === '0') return 'ɚ';
  return IPA[base] || base.toLowerCase();
}

const isVowel = (p) => /\d/.test(p);
// 两个辅音能一起作音节开头的组合（重音符号放在它们前面）
const ONSETS2 = new Set(
  'PL PR P-Y BL BR B-Y TR TW T-Y DR DW D-Y KL KR KW K-Y GL GR GW G-Y FL FR F-Y TH-R TH-W SH-R V-Y SL SM SN SP ST SK SW M-Y N-Y HH-Y'
    .split(' ')
    .map((x) => (x.includes('-') ? x.replace('-', ' ') : x.length === 2 ? `${x[0]} ${x[1]}` : x)),
);
const onsetPair = (a, b) => ONSETS2.has(`${a} ${b}`);

/** 重音符号放在音节开头：首音节放词首，其余按「最长合法开头」切分 */
function toIpa(phones, { stress = true } = {}) {
  if (!phones) return '';
  const bare = phones.map((p) => p.replace(/\d/, ''));
  const marks = new Array(phones.length).fill('');
  if (stress && phones.filter(isVowel).length > 1) {
    let prevV = -1;
    phones.forEach((p, i) => {
      if (!isVowel(p)) return;
      const s = p.match(/\d/)[0];
      if (s === '1' || s === '2') {
        let at = i;
        if (prevV < 0) at = 0;
        else {
          const cons = i - prevV - 1;
          if (cons >= 2 && onsetPair(bare[i - 2], bare[i - 1])) at = i - 2;
          else if (cons >= 1) at = i - 1;
        }
        marks[at] = s === '1' ? 'ˈ' : 'ˌ';
      }
      prevV = i;
    });
  }
  return phones.map((p, i) => marks[i] + ipaOf(p)).join('');
}

/** 一句话 → [{word, phones, ipa}]（查不到的词 phones 为 null） */
function sentencePhones(text) {
  return String(text || '')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => norm(w))
    .map((w) => {
      const phones = phonesOf(w);
      return { word: w, phones, ipa: phones ? toIpa(phones) : '' };
    });
}

/** 常见易错音的中文提示（中国学习者） */
const PHONE_TIPS = {
  TH: '舌尖轻放在上下齿之间送气，不要发成 /s/ 或 /f/',
  DH: '舌尖放在齿间并振动声带，不要发成 /z/ 或 /d/',
  V: '上齿轻咬下唇并振动声带，不要发成 /w/',
  R: '舌尖向后卷、不碰上颚，嘴唇略圆',
  L: '舌尖抵住上齿龈；词尾的 /l/ 舌根抬起（暗 L）',
  N: '舌尖抵住上齿龈，气流从鼻腔出',
  NG: '舌根抵住软腭，气流从鼻腔出，不要加 /g/',
  IY: '长音 /iː/：嘴角向两边拉开，发音拉长',
  IH: '短音 /ɪ/：放松、短促，比 /iː/ 开一点',
  AE: '/æ/：嘴张大、嘴角拉开，介于「哎」和「啊」之间',
  EH: '/e/：嘴半开，比 /æ/ 小',
  UW: '长音 /uː/：圆唇并拉长',
  UH: '短音 /ʊ/：放松、短促',
  Z: '振动声带，不要发成 /s/',
  S: '舌尖靠近上齿龈送气，不要发成 /θ/',
  SH: '/ʃ/：嘴唇略圆、向前突',
  W: '双唇收圆再快速张开，不要咬唇',
};

module.exports = {
  phonesOf,
  allPhonesOf,
  toIpa,
  sentencePhones,
  norm,
  ipaOf,
  PHONE_TIPS,
  load,
  _reset: () => (dict = null),
};
