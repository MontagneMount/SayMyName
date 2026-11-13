/**
 * 1.1.5 AI 生成素材 IPC
 * ai:generateDoc ({ reqId, topic, level, words, genre }) → { title, text, paragraphs, keywords, words, check, model }
 * 只生成草稿；界面确认后走 import:text（断句、翻译、配音和普通粘贴一样）。取消复用 ai:cancel。
 */
const { createGenerator } = require('../lib/generate');

function register(ipcMain, ctx) {
  ipcMain.handle('ai:generateDoc', async (e, { reqId, ...params } = {}) => {
    const ac = new AbortController();
    const id = String(reqId || Date.now());
    if (ctx.aiRunning) ctx.aiRunning.set(id, ac);
    try {
      const r = await createGenerator({ llm: ctx.getLlm() }).generate(params, { signal: ac.signal });
      if (ctx.onEvent)
        ctx.onEvent({ type: 'ai.generate', level: r.params.level, genre: r.params.genre, ok: r.check.ok });
      return r;
    } catch (err) {
      throw new Error(`${(err && err.code) || 'ERROR'}|${(err && err.message) || err}`);
    } finally {
      if (ctx.aiRunning) ctx.aiRunning.delete(id);
    }
  });
}

module.exports = { register };
