/**
 * 纠错 IPC（规划 2.2.3）
 * ai:correct ({ reqId, text, mode, refresh }) → { original, corrected, edits, alternatives, overall, unchanged, cached, model }
 * 取消复用 ai:cancel（同一个 reqId 表，由 ai.js 提供 running）。
 */
const { createCorrector } = require('../lib/correct');

function register(ipcMain, ctx) {
  let corrector = null;
  const get = () => {
    if (!corrector) corrector = createCorrector({ llm: ctx.getLlm(), cacheDir: ctx.getDirs().aiCache });
    return corrector;
  };
  ipcMain.handle('ai:correct', async (e, { reqId, text, mode, refresh } = {}) => {
    const ac = new AbortController();
    const id = String(reqId || Date.now());
    if (ctx.aiRunning) ctx.aiRunning.set(id, ac);
    try {
      const r = await get().correct({ text, mode, refresh, signal: ac.signal });
      if (ctx.onEvent) ctx.onEvent({ type: 'ai.correct', cached: r.cached, edits: r.edits.length });
      return r;
    } catch (err) {
      throw new Error(`${(err && err.code) || 'ERROR'}|${(err && err.message) || err}`);
    } finally {
      if (ctx.aiRunning) ctx.aiRunning.delete(id);
    }
  });
}

module.exports = { register };
