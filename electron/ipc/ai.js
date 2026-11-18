/**
 * AI 学习功能 IPC（规划 2.2.4 起）
 * ai:ready   (route)                                 → { ready, provider }：这个用途有没有可用的模型
 * ai:explain ({ reqId, text, prev, next, title, refresh }) → { text, cached, model }
 *            流式片段通过 'ai-delta' 事件推给发起的窗口：{ reqId, delta }
 * ai:cancel  (reqId)                                 → 取消进行中的请求
 */
const { createExplainer } = require('../lib/explain');

function register(ipcMain, ctx) {
  const running = ctx.aiRunning || new Map();
  let explainer = null;
  const getExplainer = () => {
    if (!explainer) explainer = createExplainer({ llm: ctx.getLlm(), cacheDir: ctx.getDirs().aiCache });
    return explainer;
  };

  ipcMain.handle('ai:ready', (e, route = 'explain') => {
    const llm = ctx.getLlm();
    const p = llm && llm.resolve(route);
    return { ready: !!(llm && llm.ready(route)), provider: p ? p.name : '' };
  });

  ipcMain.handle('ai:explain', async (e, { reqId, text, prev, next, title, refresh } = {}) => {
    const id = String(reqId || Date.now());
    const ac = new AbortController();
    running.set(id, ac);
    const send = (delta) => {
      try {
        if (!e.sender.isDestroyed()) e.sender.send('ai-delta', { reqId: id, delta });
      } catch (_) {}
    };
    try {
      const r = await getExplainer().explain({ text, prev, next, title, refresh, onDelta: send, signal: ac.signal });
      if (ctx.onEvent) ctx.onEvent({ type: 'ai.explain', cached: r.cached });
      return r;
    } catch (err) {
      // 带上 code，界面可以按 NO_PROVIDER / NO_KEY / ABORTED 给不同提示
      const out = new Error(err && err.message ? err.message : String(err));
      out.message = `${(err && err.code) || 'ERROR'}|${out.message}`;
      throw out;
    } finally {
      running.delete(id);
    }
  });

  ipcMain.handle('ai:cancel', (e, reqId) => {
    const ac = running.get(String(reqId));
    if (ac) ac.abort();
    return !!ac;
  });
}

module.exports = { register };
