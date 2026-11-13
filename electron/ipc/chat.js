/**
 * 对话陪练 IPC（规划 2.2.1，第一版文字对话）
 * chat:roles ()                                        → 角色列表
 * chat:turn  ({ reqId, roleId, scene, level, history, speak }) → { text, model, audios }
 *            流式片段走 'ai-delta'（同 reqId），取消用 ai:cancel。
 *            speak = { voice?, rate? } 时边生成边按句配音：每句配好就发 'chat-audio' { reqId, idx, text, file }（2.2.1 语音版）
 * chat:listen ({ reqId, bytes, mime })                → { text, ms, duration }：按住说话的录音转文字（常驻识别）
 * chat:warm   ()                                      → 预热识别模型
 */
const path = require('path');
const { loadRoles, customRole, buildMessages, createSentenceSplitter } = require('../lib/conversation');

function roleDirs() {
  const list = [];
  if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'roles'));
  list.push(path.join(__dirname, '..', '..', 'content', 'roles'));
  return list;
}

function register(ipcMain, ctx) {
  const dirs = ctx.roleDirs || roleDirs();
  let cache = null;
  const roles = () => (cache = cache || loadRoles(dirs));

  ipcMain.handle('chat:roles', () => roles());

  ipcMain.handle('chat:turn', async (e, { reqId, roleId, scene, level, history, speak } = {}) => {
    const role = roleId === 'custom' ? customRole({ scene, level }) : roles().find((r) => r.id === roleId);
    if (!role) throw new Error('ERROR|找不到这个角色');
    const id = String(reqId || Date.now());
    const ac = new AbortController();
    if (ctx.aiRunning) ctx.aiRunning.set(id, ac);
    const emit = (ch, payload) => {
      try {
        if (e.sender && !e.sender.isDestroyed()) e.sender.send(ch, payload);
      } catch (_) {}
    };
    // 分句配音：按顺序一句一句合成（保证播放顺序），合成好一句发一句
    let chain = Promise.resolve();
    let audios = 0;
    const splitter =
      speak && ctx.ttsEnsure
        ? createSentenceSplitter((sentence) => {
            const idx = audios++;
            chain = chain.then(async () => {
              if (ac.signal.aborted) return;
              try {
                const a = await ctx.ttsEnsure(sentence, { voice: speak.voice || role.voice, rate: speak.rate });
                if (!ac.signal.aborted) emit('chat-audio', { reqId: id, idx, text: sentence, file: a.file });
              } catch (err) {
                emit('chat-audio', { reqId: id, idx, text: sentence, error: (err && err.message) || String(err) });
              }
            });
          })
        : null;
    try {
      const r = await ctx.getLlm().chat({
        route: 'chat',
        messages: buildMessages(role, history, { level }),
        stream: true,
        onDelta: (delta) => {
          emit('ai-delta', { reqId: id, delta });
          if (splitter) splitter.push(delta);
        },
        signal: ac.signal,
        temperature: 0.7,
        maxTokens: 220,
        timeoutMs: 60000,
      });
      if (splitter) {
        splitter.end();
        await chain;
      }
      if (ctx.onEvent) ctx.onEvent({ type: 'ai.chat', role: role.id, voice: !!speak });
      return { text: String(r.text || '').trim(), model: r.model, audios };
    } catch (err) {
      throw new Error(`${(err && err.code) || 'ERROR'}|${(err && err.message) || err}`);
    } finally {
      if (ctx.aiRunning) ctx.aiRunning.delete(id);
    }
  });

  ipcMain.handle('chat:listen', async (e, { reqId, bytes, mime } = {}) => {
    if (!ctx.speechToText) throw new Error('ERROR|语音识别不可用');
    if (!bytes || !bytes.length) throw new Error('ERROR|没有录到声音');
    const id = String(reqId || Date.now());
    const ac = new AbortController();
    if (ctx.aiRunning) ctx.aiRunning.set(id, ac);
    const t0 = Date.now();
    try {
      const r = await ctx.speechToText({ bytes, mime, signal: ac.signal });
      return { text: String((r && r.text) || '').trim(), ms: Date.now() - t0, duration: (r && r.duration) || 0 };
    } catch (err) {
      throw new Error(`${(err && err.code) || 'ASR'}|${(err && err.message) || err}`);
    } finally {
      if (ctx.aiRunning) ctx.aiRunning.delete(id);
    }
  });

  ipcMain.handle('chat:warm', () => (ctx.warmChatAsr ? ctx.warmChatAsr() : null));
}

module.exports = { register, roleDirs };
