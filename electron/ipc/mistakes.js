/**
 * 2.3.3 错题本 IPC
 * mistakes:add      ({ kind, target, answer, zh, source }) → { item, isNew }
 * mistakes:list     ({ kind, view, sinceDays }) → { items, stats }
 * mistakes:practice ({ id, ok, answer }) → { removed, item }
 * mistakes:remove   ({ id }) → boolean
 * 同时写 F2 事件 mistake.add / mistake.cleared。
 */
const path = require('path');
const { createMistakes } = require('../lib/mistakes');

function register(ipcMain, ctx) {
  let book = null;
  const get = () => (book = book || createMistakes(path.join(ctx.getDirs().base, 'mistakes.json')));
  const log = (type, data) => {
    try {
      if (ctx.onEvent) ctx.onEvent({ type, ...data });
    } catch (_) {}
  };

  ipcMain.handle('mistakes:add', (e, p = {}) => {
    const r = get().add(p);
    // 1.2.4：拼错的单词也算进「我的难词」
    if (r.item.kind === 'word' && ctx.getMyWords && ctx.getMyWords()) {
      try {
        ctx
          .getMyWords()
          .record(r.item.target, { source: 'spelling', docId: r.item.source.docId, segId: r.item.source.segId });
      } catch (_) {}
    }
    log('mistake.add', { kind: r.item.kind, view: r.item.source.view, isNew: r.isNew });
    return r;
  });
  ipcMain.handle('mistakes:list', (e, p = {}) => ({ items: get().list(p), stats: get().stats() }));
  ipcMain.handle('mistakes:practice', (e, { id, ok, answer } = {}) => {
    const r = get().practice(String(id || ''), { ok: !!ok, answer });
    if (r.removed) log('mistake.cleared', { kind: r.item.kind });
    return r;
  });
  ipcMain.handle('mistakes:remove', (e, { id } = {}) => get().remove(String(id || '')));
  return { get };
}

module.exports = { register };
