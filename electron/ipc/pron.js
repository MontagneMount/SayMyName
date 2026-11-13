/**
 * 发音练习 IPC（规划 1.3.2）
 * pron:pair ({ reqId, bytes, mime, word, other }) → { heard, gop: { target, other, verdict, phones } | null, gopError }
 *   识别结果交给界面判定（judgeHeard）；打开了音素级评分（实验）时再用音素模型比较目标词和对立词。
 */
const { comparePair } = require('../lib/pron/scorer');

function register(ipcMain, ctx) {
  ipcMain.handle('pron:pair', async (e, { reqId, bytes, mime, word, other } = {}) => {
    if (!bytes || !bytes.length) throw new Error('EMPTY|没有录到声音');
    if (!word || !other) throw new Error('ERROR|缺少词对');
    const id = String(reqId || Date.now());
    const ac = new AbortController();
    if (ctx.aiRunning) ctx.aiRunning.set(id, ac);
    try {
      const heard = await ctx.speechToText({ bytes, mime, signal: ac.signal });
      let gop = null;
      let gopError = '';
      const s = (ctx.getSettings && ctx.getSettings()) || {};
      if (s.phonemeScoring && ctx.phonemeLogitsOfBytes) {
        try {
          gop = comparePair(await ctx.phonemeLogitsOfBytes({ bytes, mime, signal: ac.signal }), { word, other });
        } catch (err) {
          gopError = (err && err.message) || String(err);
        }
      }
      return { heard: (heard && heard.text) || '', gop, gopError };
    } catch (err) {
      throw new Error(`${(err && err.code) || 'ERROR'}|${(err && err.message) || err}`);
    } finally {
      if (ctx.aiRunning) ctx.aiRunning.delete(id);
    }
  });
}

module.exports = { register };
