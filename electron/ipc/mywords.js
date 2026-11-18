/**
 * 1.2.4 我的难词 IPC
 * mywords:list   ({ source, limit }) → 按热度排序的难词（带出错来源和最近 3 次出错的句子）
 * mywords:remove ({ word }) → boolean
 * mywords:favorite ({ word, text }) → 收藏后的词条；不是英文单词返回 null（停用词也收，Q41）
 */
function register(ipcMain, ctx) {
  const get = () => ctx.getMyWords && ctx.getMyWords();
  ipcMain.handle('mywords:list', (e, { source = '', limit = 200 } = {}) => {
    const m = get();
    if (!m) return [];
    const docs = new Map((ctx.getDocs() || []).map((d) => [d.id, d]));
    return m.list({ source, limit: Math.max(1, Math.min(500, limit)) }).map((x) => ({
      ...x,
      contexts: x.contexts.map((c) => {
        const d = c.docId ? docs.get(c.docId) : null;
        const idx = d && c.segId ? (d.segments || []).findIndex((s) => s.id === c.segId) : -1;
        return { ...c, title: d ? d.title : '', idx, alive: idx >= 0 };
      }),
    }));
  });
  ipcMain.handle('mywords:favorite', (e, { word, text = '' } = {}) => {
    const m = get();
    return m ? m.favorite(word, { text }) : null;
  });
  ipcMain.handle('mywords:remove', (e, { word } = {}) => {
    const m = get();
    return m ? m.remove(word) : false;
  });
}

module.exports = { register };
