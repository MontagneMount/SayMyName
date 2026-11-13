/**
 * 考试词表与离线词典相关 IPC（规划 1.2.1）。
 * wordlist:list   → [{ tag, name, count }]
 * wordlist:words  → { tag, total, words: [{ word, zh, phonetic }] }（按词频排序，可分页）
 * wordlist:progress → { tag, total, learning, mastered }
 * wordlist:fresh  → 还没进生词本的新词
 * dict:status     → { available, size }
 */
const ecdict = require('../lib/ecdict');

/** 词表进度：词表里的词有多少已经进了生词本、多少已掌握（掌握标准由 isMastered 决定） */
function progressOf(tag, bank, isMastered) {
  const all = ecdict.listByTag(tag);
  let learning = 0;
  let mastered = 0;
  for (const w of all) {
    const e = bank[w.toLowerCase()];
    if (!e) continue;
    if (isMastered(e)) mastered++;
    else learning++;
  }
  return { tag, total: all.length, learning, mastered };
}

/** 没接 FSRS 之前的掌握标准：拼对过且拼对次数不少于拼错次数 */
const defaultMastered = (e) => (e.correct || 0) > 0 && (e.correct || 0) >= (e.wrong || 0);

/** 从词表里挑还没进生词本的新词（按词频，常用词先学） */
function freshWords(tag, bank, limit) {
  const out = [];
  for (const w of ecdict.listByTag(tag)) {
    if (out.length >= limit) break;
    if (!bank[w.toLowerCase()]) out.push(w);
  }
  return out;
}

function register(ipcMain, ctx = {}) {
  const bank = () => (ctx.getVocab && ctx.getVocab() ? ctx.getVocab().all() : {});
  const mastered = () => (ctx.isMastered ? ctx.isMastered : defaultMastered);
  ipcMain.handle('wordlist:progress', (e, { tag } = {}) => progressOf(tag, bank(), mastered()));
  ipcMain.handle('wordlist:fresh', (e, { tag, limit = 20 } = {}) => freshWords(tag, bank(), limit));
  ipcMain.handle('wordlist:list', () => ecdict.wordlists());
  ipcMain.handle('wordlist:words', (e, { tag, offset = 0, limit = 50 } = {}) => {
    const all = ecdict.listByTag(tag);
    const words = all.slice(offset, offset + limit).map((w) => {
      const d = ecdict.lookup(w) || {};
      return { word: w, zh: d.zh || '', phonetic: d.phonetic || '' };
    });
    return { tag, total: all.length, words };
  });
  ipcMain.handle('dict:status', () => {
    const db = ecdict.load();
    return { available: !!db, size: db ? db.size : 0 };
  });
}

module.exports = { register, progressOf, freshWords, defaultMastered };
