/**
 * 间隔重复 IPC（规划 2.3.1）
 * srs:due     ({ limit, tag, kind }) → { words: [...], dueCount, newCount, newLeft }
 * srs:review  ({ word, rating, zh, source }) → 更新后的条目
 * srs:regrade ({ word, rating }) → 用复习前的状态按新评级重算（拼对后改判“太简单”）
 * srs:stats   () → 各状态词数、今天到期数、剩余新词配额
 */
const srs = require('../lib/srs');

function register(ipcMain, ctx) {
  const vocab = () => ctx.getVocab();
  const settings = () => (ctx.getSettings ? ctx.getSettings() : {}) || {};
  const opts = () => ({ retention: settings().srsRetention || 0.9 });
  const newPerDay = () => Math.max(0, parseInt(settings().srsNewPerDay, 10) || 0) || 20;
  const emit = (ev) => {
    try {
      if (ctx.onEvent) ctx.onEvent(ev);
    } catch (_) {}
  };

  ipcMain.handle('srs:due', (e, { limit = 50, tag = '', kind = 'word' } = {}) => {
    const entries = Object.values(vocab().all());
    const byTag = tag ? (x) => x.source === 'wordlist:' + tag : null;
    const byKind = srs.kindFilter(kind);
    const filter = byTag && byKind ? (x) => byTag(x) && byKind(x) : byTag || byKind;
    const r = srs.dueList(entries, { limit, newPerDay: newPerDay(), filter });
    return { words: [...r.due, ...r.fresh], dueCount: r.due.length, newCount: r.fresh.length, newLeft: r.newLeft };
  });

  ipcMain.handle('srs:review', (e, payload = {}) => applyReview(payload));
  ipcMain.handle('srs:regrade', (e, { word, rating } = {}) => {
    const entry = vocab().get(word);
    if (!entry) return null;
    const r = srs.regrade(entry, rating, opts());
    emit({ type: 'vocab.review', ...r.log, regrade: true });
    return vocab().update(word, { fsrs: r.fsrs });
  });
  ipcMain.handle('srs:stats', () => srs.stats(Object.values(vocab().all()), { newPerDay: newPerDay() }));

  /** 供 vocab:mark 复用 */
  function applyReview({ word, rating, zh = '', source = '' }) {
    const v = vocab();
    const entry = v.get(word) || { word: String(word || '').toLowerCase() };
    const r = srs.review(entry, rating, opts());
    const patch = { fsrs: r.fsrs, fsrsPrev: r.fsrsPrev };
    if (!v.get(word)) {
      if (zh) patch.zh = zh;
      if (source) patch.source = source;
    }
    emit({ type: 'vocab.review', ...r.log, isNew: !entry.fsrs });
    return v.update(word, patch);
  }

  return { applyReview };
}

module.exports = { register };
