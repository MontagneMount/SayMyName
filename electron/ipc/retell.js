/**
 * 自由复述 IPC（规划 2.1.6）
 * retell:run ({ reqId, docId, source, bytes, mime, seconds }) → { transcript, local, ai, aiError, total, ms }
 *   录音 → 常驻识别（长录音自动分块）→ 关键词覆盖率 + AI 评价（配了模型时）。取消用 ai:cancel。
 */
const { createRetell } = require('../lib/retell');

function register(ipcMain, ctx) {
  ipcMain.handle('retell:run', async (e, { reqId, docId, source, bytes, mime, seconds } = {}) => {
    if (!ctx.speechToText) throw new Error('ERROR|语音识别不可用');
    if (!bytes || !bytes.length) throw new Error('EMPTY|没有录到声音');
    const id = String(reqId || Date.now());
    const ac = new AbortController();
    if (ctx.aiRunning) ctx.aiRunning.set(id, ac);
    const t0 = Date.now();
    try {
      const heard = await ctx.speechToText({ bytes, mime, signal: ac.signal, long: true });
      const r = await createRetell({ llm: ctx.getLlm && ctx.getLlm() }).evaluate({
        source,
        transcript: (heard && heard.text) || '',
        signal: ac.signal,
      });
      if (ctx.onEvent)
        ctx.onEvent({
          type: 'retell.attempt',
          docId: docId || null,
          score: r.total,
          coverage: r.local.rate,
          seconds: Number(seconds) || 0,
          ai: !!r.ai,
        });
      return { ...r, ms: Date.now() - t0 };
    } catch (err) {
      throw new Error(`${(err && err.code) || 'ERROR'}|${(err && err.message) || err}`);
    } finally {
      if (ctx.aiRunning) ctx.aiRunning.delete(id);
    }
  });
}

module.exports = { register };
