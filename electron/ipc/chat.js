/**
 * 对话陪练 IPC（规划 2.2.1，第一版文字对话）
 * chat:roles ()                                        → 角色列表
 * chat:turn  ({ reqId, roleId, scene, level, history }) → { text, model }；流式片段走 'ai-delta'（同 reqId），取消用 ai:cancel
 */
const path = require('path');
const { loadRoles, customRole, buildMessages } = require('../lib/conversation');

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

  ipcMain.handle('chat:turn', async (e, { reqId, roleId, scene, level, history } = {}) => {
    const role = roleId === 'custom' ? customRole({ scene, level }) : roles().find((r) => r.id === roleId);
    if (!role) throw new Error('ERROR|找不到这个角色');
    const id = String(reqId || Date.now());
    const ac = new AbortController();
    if (ctx.aiRunning) ctx.aiRunning.set(id, ac);
    const send = (delta) => {
      try {
        if (e.sender && !e.sender.isDestroyed()) e.sender.send('ai-delta', { reqId: id, delta });
      } catch (_) {}
    };
    try {
      const r = await ctx.getLlm().chat({
        route: 'chat',
        messages: buildMessages(role, history, { level }),
        stream: true,
        onDelta: send,
        signal: ac.signal,
        temperature: 0.7,
        maxTokens: 220,
        timeoutMs: 60000,
      });
      if (ctx.onEvent) ctx.onEvent({ type: 'ai.chat', role: role.id });
      return { text: String(r.text || '').trim(), model: r.model };
    } catch (err) {
      throw new Error(`${(err && err.code) || 'ERROR'}|${(err && err.message) || err}`);
    } finally {
      if (ctx.aiRunning) ctx.aiRunning.delete(id);
    }
  });
}

module.exports = { register, roleDirs };
